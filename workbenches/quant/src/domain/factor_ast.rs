//! Pure Zero-I/O Recursive-Descent Factor Algebraic AST & Tokenizer
//!
//! Evaluates causal point-in-time OHLCV expressions (`+`, `-`, `*`, `/`, `>`, `<`,
//! parentheses, numeric constants, `delay`, `delta`, `sma`, `ema`, `std`, `zscore`, `rsi`)
//! strictly on `history[..=idx]` without arbitrary code execution.

use super::engine::OhlcvBar;

#[derive(Debug, Clone, PartialEq)]
pub enum BarField {
    Open,
    High,
    Low,
    Close,
    Volume,
    Returns,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Gt,
    Lt,
}

#[derive(Debug, Clone, PartialEq)]
pub enum FactorAst {
    Const(f64),
    Field(BarField),
    Neg(Box<FactorAst>),
    Binary {
        op: BinOp,
        lhs: Box<FactorAst>,
        rhs: Box<FactorAst>,
    },
    Delay(Box<FactorAst>, usize),
    Delta(Box<FactorAst>, usize),
    Sma(Box<FactorAst>, usize),
    Ema(Box<FactorAst>, usize),
    Std(Box<FactorAst>, usize),
    ZScore(Box<FactorAst>, usize),
    Rsi(usize),
}

impl FactorAst {
    pub fn eval_at(&self, idx: usize, history: &[OhlcvBar]) -> Option<f64> {
        if idx >= history.len() {
            return None;
        }
        match self {
            Self::Const(v) => v.is_finite().then_some(*v),
            Self::Field(f) => {
                let b = &history[idx];
                match f {
                    BarField::Open => Some(b.open),
                    BarField::High => Some(b.high),
                    BarField::Low => Some(b.low),
                    BarField::Close => Some(b.close),
                    BarField::Volume => Some(b.volume),
                    BarField::Returns => (idx > 0 && history[idx - 1].close.abs() >= 1e-12)
                        .then(|| b.close / history[idx - 1].close - 1.0),
                }
            }
            Self::Neg(inner) => inner.eval_at(idx, history).map(|v| -v),
            Self::Binary { op, lhs, rhs } => {
                let (l, r) = (lhs.eval_at(idx, history)?, rhs.eval_at(idx, history)?);
                let out = match op {
                    BinOp::Add => l + r,
                    BinOp::Sub => l - r,
                    BinOp::Mul => l * r,
                    BinOp::Div => (r.abs() >= 1e-12).then(|| l / r)?,
                    BinOp::Gt => {
                        if l > r {
                            1.0
                        } else {
                            -1.0
                        }
                    }
                    BinOp::Lt => {
                        if l < r {
                            1.0
                        } else {
                            -1.0
                        }
                    }
                };
                out.is_finite().then_some(out)
            }
            Self::Delay(inner, n) => (idx >= *n)
                .then(|| inner.eval_at(idx - *n, history))
                .flatten(),
            Self::Delta(inner, n) => {
                if idx < *n {
                    None
                } else {
                    Some(inner.eval_at(idx, history)? - inner.eval_at(idx - *n, history)?)
                }
            }
            Self::Sma(inner, n) => {
                let w = (*n).max(1);
                if idx + 1 < w {
                    return None;
                }
                let mut sum = 0.0;
                for k in (idx + 1 - w)..=idx {
                    sum += inner.eval_at(k, history)?;
                }
                Some(sum / w as f64)
            }
            Self::Ema(inner, n) => {
                let w = (*n).max(1);
                if idx + 1 < w {
                    return None;
                }
                let alpha = 2.0 / (w as f64 + 1.0);
                let start = idx + 1 - w;
                let mut ema = inner.eval_at(start, history)?;
                for k in (start + 1)..=idx {
                    ema = alpha * inner.eval_at(k, history)? + (1.0 - alpha) * ema;
                }
                Some(ema)
            }
            Self::Std(inner, n) => {
                let w = (*n).max(2);
                if idx + 1 < w {
                    return None;
                }
                let mut vals = Vec::with_capacity(w);
                for k in (idx + 1 - w)..=idx {
                    vals.push(inner.eval_at(k, history)?);
                }
                let mean = vals.iter().sum::<f64>() / w as f64;
                Some((vals.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / w as f64).sqrt())
            }
            Self::ZScore(inner, n) => {
                let w = (*n).max(2);
                if idx + 1 < w {
                    return None;
                }
                let mut vals = Vec::with_capacity(w);
                for k in (idx + 1 - w)..=idx {
                    vals.push(inner.eval_at(k, history)?);
                }
                let mean = vals.iter().sum::<f64>() / w as f64;
                let std = (vals.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / w as f64).sqrt();
                Some(if std < 1e-12 {
                    0.0
                } else {
                    (vals[w - 1] - mean) / std
                })
            }
            Self::Rsi(period) => {
                let p = (*period).max(2);
                (idx >= p)
                    .then(|| super::portal::compute_wilder_rsi_slice(&history[..=idx], p))
                    .flatten()
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Gt,
    Lt,
    LParen,
    RParen,
    Comma,
}

fn tokenize(src: &str) -> Result<Vec<Tok>, String> {
    let mut out = Vec::new();
    let chars: Vec<char> = src.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
        } else if c.is_ascii_digit()
            || (c == '.' && chars.get(i + 1).is_some_and(|n| n.is_ascii_digit()))
        {
            let start = i;
            i += 1;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            let s: String = chars[start..i].iter().collect();
            out.push(Tok::Num(s.parse::<f64>().map_err(|e| e.to_string())?));
        } else if c.is_ascii_alphabetic() || c == '_' {
            let start = i;
            i += 1;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let s: String = chars[start..i].iter().collect();
            out.push(Tok::Ident(s.to_ascii_lowercase()));
        } else {
            out.push(match c {
                '+' => Tok::Plus,
                '-' => Tok::Minus,
                '*' => Tok::Star,
                '/' => Tok::Slash,
                '>' => Tok::Gt,
                '<' => Tok::Lt,
                '(' => Tok::LParen,
                ')' => Tok::RParen,
                ',' => Tok::Comma,
                other => return Err(format!("Unexpected character '{other}'")),
            });
            i += 1;
        }
    }
    Ok(out)
}

struct Parser {
    toks: Vec<Tok>,
    pos: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.pos)
    }

    fn next(&mut self) -> Option<Tok> {
        let t = self.toks.get(self.pos).cloned();
        if t.is_some() {
            self.pos += 1;
        }
        t
    }

    fn expect_rparen(&mut self) -> Result<(), String> {
        match self.next() {
            Some(Tok::RParen) => Ok(()),
            other => Err(format!("Expected ')', got {other:?}")),
        }
    }

    fn parse_cmp(&mut self) -> Result<FactorAst, String> {
        let mut node = self.parse_add()?;
        while let Some(op) = match self.peek() {
            Some(Tok::Gt) => Some(BinOp::Gt),
            Some(Tok::Lt) => Some(BinOp::Lt),
            _ => None,
        } {
            self.next();
            let rhs = self.parse_add()?;
            node = FactorAst::Binary {
                op,
                lhs: Box::new(node),
                rhs: Box::new(rhs),
            };
        }
        Ok(node)
    }

    fn parse_add(&mut self) -> Result<FactorAst, String> {
        let mut node = self.parse_mul()?;
        while let Some(op) = match self.peek() {
            Some(Tok::Plus) => Some(BinOp::Add),
            Some(Tok::Minus) => Some(BinOp::Sub),
            _ => None,
        } {
            self.next();
            let rhs = self.parse_mul()?;
            node = FactorAst::Binary {
                op,
                lhs: Box::new(node),
                rhs: Box::new(rhs),
            };
        }
        Ok(node)
    }

    fn parse_mul(&mut self) -> Result<FactorAst, String> {
        let mut node = self.parse_unary()?;
        while let Some(op) = match self.peek() {
            Some(Tok::Star) => Some(BinOp::Mul),
            Some(Tok::Slash) => Some(BinOp::Div),
            _ => None,
        } {
            self.next();
            let rhs = self.parse_unary()?;
            node = FactorAst::Binary {
                op,
                lhs: Box::new(node),
                rhs: Box::new(rhs),
            };
        }
        Ok(node)
    }

    fn parse_unary(&mut self) -> Result<FactorAst, String> {
        if matches!(self.peek(), Some(Tok::Minus)) {
            self.next();
            return Ok(FactorAst::Neg(Box::new(self.parse_unary()?)));
        }
        if matches!(self.peek(), Some(Tok::Plus)) {
            self.next();
        }
        self.parse_primary()
    }

    fn parse_series_and_window(
        &mut self,
        default_w: usize,
    ) -> Result<(Box<FactorAst>, usize), String> {
        let first = self.parse_cmp()?;
        if matches!(self.peek(), Some(Tok::Comma)) {
            self.next();
            let Some(Tok::Num(n)) = self.next() else {
                return Err("Window length must be a positive number".into());
            };
            self.expect_rparen()?;
            Ok((Box::new(first), (n as usize).clamp(1, 500)))
        } else {
            self.expect_rparen()?;
            if let FactorAst::Const(n) = first {
                Ok((
                    Box::new(FactorAst::Field(BarField::Close)),
                    (n as usize).clamp(1, 500),
                ))
            } else {
                Ok((Box::new(first), default_w))
            }
        }
    }

    fn parse_primary(&mut self) -> Result<FactorAst, String> {
        match self.next() {
            Some(Tok::Num(v)) => Ok(FactorAst::Const(v)),
            Some(Tok::LParen) => {
                let inner = self.parse_cmp()?;
                self.expect_rparen()?;
                Ok(inner)
            }
            Some(Tok::Ident(name)) => {
                if !matches!(self.peek(), Some(Tok::LParen)) {
                    return match name.as_str() {
                        "close" | "c" => Ok(FactorAst::Field(BarField::Close)),
                        "open" | "o" => Ok(FactorAst::Field(BarField::Open)),
                        "high" | "h" => Ok(FactorAst::Field(BarField::High)),
                        "low" | "l" => Ok(FactorAst::Field(BarField::Low)),
                        "volume" | "vol" | "v" => Ok(FactorAst::Field(BarField::Volume)),
                        "returns" | "ret" => Ok(FactorAst::Field(BarField::Returns)),
                        other => Err(format!("Unknown series identifier '{other}'")),
                    };
                }
                self.next();
                match name.as_str() {
                    "delay" | "lag" => {
                        let (e, w) = self.parse_series_and_window(1)?;
                        Ok(FactorAst::Delay(e, w))
                    }
                    "delta" => {
                        let (e, w) = self.parse_series_and_window(1)?;
                        Ok(FactorAst::Delta(e, w))
                    }
                    "sma" | "ts_mean" | "mean" => {
                        let (e, w) = self.parse_series_and_window(10)?;
                        Ok(FactorAst::Sma(e, w))
                    }
                    "ema" => {
                        let (e, w) = self.parse_series_and_window(10)?;
                        Ok(FactorAst::Ema(e, w))
                    }
                    "std" | "ts_std" | "volatility" => {
                        let (e, w) = self.parse_series_and_window(10)?;
                        Ok(FactorAst::Std(e, w.max(2)))
                    }
                    "zscore" => {
                        let (e, w) = self.parse_series_and_window(20)?;
                        Ok(FactorAst::ZScore(e, w.max(2)))
                    }
                    "rsi" => {
                        let (_, w) = self.parse_series_and_window(14)?;
                        Ok(FactorAst::Rsi(w.clamp(2, 100)))
                    }
                    "momentum" | "roc" => {
                        let (e, w) = self.parse_series_and_window(5)?;
                        Ok(FactorAst::Binary {
                            op: BinOp::Sub,
                            lhs: Box::new(FactorAst::Binary {
                                op: BinOp::Div,
                                lhs: e.clone(),
                                rhs: Box::new(FactorAst::Delay(e, w)),
                            }),
                            rhs: Box::new(FactorAst::Const(1.0)),
                        })
                    }
                    "volume_momentum" => {
                        let (_, w) = self.parse_series_and_window(10)?;
                        let close = Box::new(FactorAst::Field(BarField::Close));
                        let vol = Box::new(FactorAst::Field(BarField::Volume));
                        let roc = FactorAst::Binary {
                            op: BinOp::Sub,
                            lhs: Box::new(FactorAst::Binary {
                                op: BinOp::Div,
                                lhs: close.clone(),
                                rhs: Box::new(FactorAst::Delay(close, w)),
                            }),
                            rhs: Box::new(FactorAst::Const(1.0)),
                        };
                        let rel_v = FactorAst::Binary {
                            op: BinOp::Div,
                            lhs: vol.clone(),
                            rhs: Box::new(FactorAst::Sma(vol, w)),
                        };
                        Ok(FactorAst::Binary {
                            op: BinOp::Mul,
                            lhs: Box::new(roc),
                            rhs: Box::new(rel_v),
                        })
                    }
                    other => Err(format!("Unsupported factor function '{other}'")),
                }
            }
            other => Err(format!("Expected expression, got {other:?}")),
        }
    }
}

pub fn try_parse_ast(formula: &str) -> Result<FactorAst, String> {
    let toks = tokenize(formula)?;
    if toks.is_empty() {
        return Err("Empty factor formula".into());
    }
    let mut p = Parser { toks, pos: 0 };
    let ast = p.parse_cmp()?;
    if p.pos != p.toks.len() {
        return Err("Trailing tokens in factor formula".into());
    }
    Ok(ast)
}
