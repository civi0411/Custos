//! Pure-Rust, zero-dependency ISO/IEC 18004 QR Code SVG Generator (Versions 1..=10, Byte Mode, EC Level L).

use std::fmt::Write as _;

struct VersionSpec {
    version: u8,
    total_data: usize,
    ecc_per_block: usize,
    g1_blocks: usize,
    g1_data: usize,
    g2_blocks: usize,
    g2_data: usize,
    align: &'static [usize],
}

const VERSION_SPECS_L: &[VersionSpec] = &[
    VersionSpec {
        version: 1,
        total_data: 19,
        ecc_per_block: 7,
        g1_blocks: 1,
        g1_data: 19,
        g2_blocks: 0,
        g2_data: 0,
        align: &[],
    },
    VersionSpec {
        version: 2,
        total_data: 34,
        ecc_per_block: 10,
        g1_blocks: 1,
        g1_data: 34,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 18],
    },
    VersionSpec {
        version: 3,
        total_data: 55,
        ecc_per_block: 15,
        g1_blocks: 1,
        g1_data: 55,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 22],
    },
    VersionSpec {
        version: 4,
        total_data: 80,
        ecc_per_block: 20,
        g1_blocks: 1,
        g1_data: 80,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 26],
    },
    VersionSpec {
        version: 5,
        total_data: 108,
        ecc_per_block: 26,
        g1_blocks: 1,
        g1_data: 108,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 30],
    },
    VersionSpec {
        version: 6,
        total_data: 136,
        ecc_per_block: 18,
        g1_blocks: 2,
        g1_data: 68,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 34],
    },
    VersionSpec {
        version: 7,
        total_data: 156,
        ecc_per_block: 20,
        g1_blocks: 2,
        g1_data: 78,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 22, 38],
    },
    VersionSpec {
        version: 8,
        total_data: 194,
        ecc_per_block: 24,
        g1_blocks: 2,
        g1_data: 97,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 24, 42],
    },
    VersionSpec {
        version: 9,
        total_data: 232,
        ecc_per_block: 30,
        g1_blocks: 2,
        g1_data: 116,
        g2_blocks: 0,
        g2_data: 0,
        align: &[6, 26, 46],
    },
    VersionSpec {
        version: 10,
        total_data: 274,
        ecc_per_block: 18,
        g1_blocks: 2,
        g1_data: 68,
        g2_blocks: 2,
        g2_data: 69,
        align: &[6, 28, 50],
    },
];

fn select_version(byte_len: usize) -> Result<&'static VersionSpec, String> {
    for spec in VERSION_SPECS_L {
        let count_bits = if spec.version <= 9 { 8 } else { 16 };
        if 4 + count_bits + byte_len * 8 <= spec.total_data * 8 {
            return Ok(spec);
        }
    }
    Err(format!(
        "QR payload ({byte_len} bytes) exceeds V10-L capacity (271 bytes)"
    ))
}

fn gf_mul(mut a: u8, mut b: u8) -> u8 {
    let mut p = 0u8;
    for _ in 0..8 {
        if (b & 1) != 0 {
            p ^= a;
        }
        let hi = (a & 0x80) != 0;
        a <<= 1;
        if hi {
            a ^= 0x1D;
        }
        b >>= 1;
    }
    p
}

fn rs_generator_poly(degree: usize) -> Vec<u8> {
    let mut poly = vec![1u8];
    let mut root = 1u8;
    for _ in 0..degree {
        let mut next = vec![0u8; poly.len() + 1];
        for (j, &coeff) in poly.iter().enumerate() {
            next[j] ^= coeff;
            next[j + 1] ^= gf_mul(coeff, root);
        }
        poly = next;
        root = gf_mul(root, 2);
    }
    poly
}

fn rs_remainder(data: &[u8], degree: usize) -> Vec<u8> {
    let gen = rs_generator_poly(degree);
    let mut rem = vec![0u8; degree];
    for &byte in data {
        let factor = byte ^ rem[0];
        rem.rotate_left(1);
        rem[degree - 1] = 0;
        for j in 0..degree {
            rem[j] ^= gf_mul(gen[j + 1], factor);
        }
    }
    rem
}

fn push_bits(out: &mut Vec<bool>, val: usize, count: usize) {
    for shift in (0..count).rev() {
        out.push(((val >> shift) & 1) != 0);
    }
}

fn encode_data_codewords(payload: &[u8], spec: &VersionSpec) -> Vec<u8> {
    let mut bits = Vec::with_capacity(spec.total_data * 8);
    push_bits(&mut bits, 0b0100, 4);
    push_bits(
        &mut bits,
        payload.len(),
        if spec.version <= 9 { 8 } else { 16 },
    );
    for &b in payload {
        push_bits(&mut bits, b as usize, 8);
    }
    let cap_bits = spec.total_data * 8;
    let term_zeros = 4.min(cap_bits.saturating_sub(bits.len()));
    bits.resize(bits.len() + term_zeros, false);
    let rem_bits = (8 - (bits.len() % 8)) % 8;
    bits.resize(bits.len() + rem_bits, false);
    let mut bytes: Vec<u8> = bits
        .as_chunks::<8>()
        .0
        .iter()
        .map(|c| c.iter().fold(0u8, |acc, &bit| (acc << 1) | u8::from(bit)))
        .collect();
    let pad = [0xECu8, 0x11u8];
    let mut idx = 0;
    while bytes.len() < spec.total_data {
        bytes.push(pad[idx % 2]);
        idx += 1;
    }
    bytes
}

fn interleave_blocks(data: &[u8], spec: &VersionSpec) -> Vec<u8> {
    let mut blocks_data = Vec::new();
    let mut blocks_ecc = Vec::new();
    let mut offset = 0;
    for (count, len) in [
        (spec.g1_blocks, spec.g1_data),
        (spec.g2_blocks, spec.g2_data),
    ] {
        for _ in 0..count {
            let slice = &data[offset..offset + len];
            blocks_data.push(slice.to_vec());
            blocks_ecc.push(rs_remainder(slice, spec.ecc_per_block));
            offset += len;
        }
    }
    let max_d = spec.g1_data.max(spec.g2_data);
    let mut out = Vec::with_capacity(spec.total_data + blocks_ecc.len() * spec.ecc_per_block);
    for col in 0..max_d {
        for blk in &blocks_data {
            if col < blk.len() {
                out.push(blk[col]);
            }
        }
    }
    for col in 0..spec.ecc_per_block {
        for ecc in &blocks_ecc {
            out.push(ecc[col]);
        }
    }
    out
}

fn compute_format_bits_ec_l_mask0() -> u16 {
    let data: u16 = 0b01000;
    let mut rem = data << 10;
    for shift in (0..=4).rev() {
        if (rem & (1 << (shift + 10))) != 0 {
            rem ^= 0x537 << shift;
        }
    }
    ((data << 10) | rem) ^ 0x5412
}

fn compute_version_info_bits(version: u8) -> u32 {
    let v = version as u32;
    let mut rem = v << 12;
    for shift in (0..=5).rev() {
        if (rem & (1 << (shift + 12))) != 0 {
            rem ^= 0x1F25 << shift;
        }
    }
    (v << 12) | rem
}

fn set_func(modules: &mut [Vec<bool>], is_func: &mut [Vec<bool>], r: usize, c: usize, dark: bool) {
    modules[r][c] = dark;
    is_func[r][c] = true;
}

pub fn build_qr_matrix(payload: &[u8]) -> Result<(usize, Vec<Vec<bool>>), String> {
    if payload.is_empty() {
        return Err("QR payload cannot be empty".into());
    }
    let spec = select_version(payload.len())?;
    let size = 17 + 4 * (spec.version as usize);
    let mut modules = vec![vec![false; size]; size];
    let mut is_func = vec![vec![false; size]; size];

    for (fr, fc) in [
        (0isize, 0isize),
        (0, (size - 7) as isize),
        ((size - 7) as isize, 0),
    ] {
        for dr in -1..=7 {
            for dc in -1..=7 {
                let (r, c) = (fr + dr, fc + dc);
                if r >= 0 && r < size as isize && c >= 0 && c < size as isize {
                    let in_7 = (0..=6).contains(&dr) && (0..=6).contains(&dc);
                    let border = dr == 0 || dr == 6 || dc == 0 || dc == 6;
                    let core = (2..=4).contains(&dr) && (2..=4).contains(&dc);
                    set_func(
                        &mut modules,
                        &mut is_func,
                        r as usize,
                        c as usize,
                        in_7 && (border || core),
                    );
                }
            }
        }
    }

    let last_idx = spec.align.len().saturating_sub(1);
    for (ri, &cr) in spec.align.iter().enumerate() {
        for (ci, &cc) in spec.align.iter().enumerate() {
            if (ri == 0 && ci == 0) || (ri == 0 && ci == last_idx) || (ri == last_idx && ci == 0) {
                continue;
            }
            for dr in -2isize..=2 {
                for dc in -2isize..=2 {
                    let dist = dr.abs().max(dc.abs());
                    set_func(
                        &mut modules,
                        &mut is_func,
                        (cr as isize + dr) as usize,
                        (cc as isize + dc) as usize,
                        dist != 1,
                    );
                }
            }
        }
    }

    for i in 8..(size - 8) {
        if !is_func[6][i] {
            set_func(&mut modules, &mut is_func, 6, i, i % 2 == 0);
        }
        if !is_func[i][6] {
            set_func(&mut modules, &mut is_func, i, 6, i % 2 == 0);
        }
    }

    set_func(&mut modules, &mut is_func, size - 8, 8, true);
    for i in 0..=8 {
        if !is_func[8][i] {
            set_func(&mut modules, &mut is_func, 8, i, false);
        }
        if !is_func[i][8] {
            set_func(&mut modules, &mut is_func, i, 8, false);
        }
    }
    for i in 0..8 {
        set_func(&mut modules, &mut is_func, 8, size - 1 - i, false);
        if i < 7 {
            set_func(&mut modules, &mut is_func, size - 1 - i, 8, false);
        }
    }

    if spec.version >= 7 {
        let vbits = compute_version_info_bits(spec.version);
        for i in 0..18 {
            let dark = ((vbits >> i) & 1) != 0;
            let (a, b) = (size - 11 + (i % 3), i / 3);
            set_func(&mut modules, &mut is_func, a, b, dark);
            set_func(&mut modules, &mut is_func, b, a, dark);
        }
    }

    let data_cw = encode_data_codewords(payload, spec);
    let all_cw = interleave_blocks(&data_cw, spec);
    let total_bits = all_cw.len() * 8;
    let mut bit_idx = 0usize;
    let mut col = (size - 1) as isize;
    let mut upward = true;
    while col > 0 {
        if col == 6 {
            col -= 1;
        }
        for step in 0..size {
            let r = if upward { size - 1 - step } else { step };
            for dc in [0isize, -1isize] {
                let c = (col + dc) as usize;
                if !is_func[r][c] {
                    let raw_bit = if bit_idx < total_bits {
                        ((all_cw[bit_idx / 8] >> (7 - (bit_idx % 8))) & 1) != 0
                    } else {
                        false
                    };
                    bit_idx += 1;
                    modules[r][c] = raw_bit ^ (r + c).is_multiple_of(2);
                }
            }
        }
        upward = !upward;
        col -= 2;
    }

    let fmt = compute_format_bits_ec_l_mask0();
    let fbit = |idx: u8| ((fmt >> idx) & 1) != 0;
    let copy1 = [
        (0, 8),
        (1, 8),
        (2, 8),
        (3, 8),
        (4, 8),
        (5, 8),
        (7, 8),
        (8, 8),
        (8, 7),
        (8, 5),
        (8, 4),
        (8, 3),
        (8, 2),
        (8, 1),
        (8, 0),
    ];
    for (pos, &(r, c)) in copy1.iter().enumerate() {
        modules[r][c] = fbit(pos as u8);
    }
    for pos in 0..8 {
        modules[8][size - 1 - pos] = fbit(pos as u8);
    }
    for pos in 8..15 {
        modules[size - 15 + pos][8] = fbit(pos as u8);
    }
    Ok((size, modules))
}

pub fn render_qr_svg(payload: &str) -> Result<String, String> {
    let (size, modules) = build_qr_matrix(payload.as_bytes())?;
    let quiet = 4usize;
    let view = size + quiet * 2;
    let mut path = String::with_capacity(size * size * 4);
    for (r, row) in modules.iter().enumerate() {
        let mut c = 0;
        while c < size {
            if row[c] {
                let start = c;
                while c < size && row[c] {
                    c += 1;
                }
                let run = c - start;
                let _ = write!(
                    &mut path,
                    "M{} {}h{}v1h-{}z",
                    start + quiet,
                    r + quiet,
                    run,
                    run
                );
            } else {
                c += 1;
            }
        }
    }
    Ok(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {view} {view}\" shape-rendering=\"crispEdges\"><rect width=\"{view}\" height=\"{view}\" fill=\"#ffffff\"/><path fill=\"#000000\" d=\"{path}\"/></svg>"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_reed_solomon_syndromes_format_bch_and_160_char_svg() {
        assert_eq!(compute_format_bits_ec_l_mask0(), 0x77C4);
        assert_eq!(compute_version_info_bits(7), 0x07C94);

        let msg = b"http://192.168.1.50:3001/?pair=custos";
        let ecc = rs_remainder(msg, 18);
        let mut root = 1u8;
        for _ in 0..18 {
            let syn = msg
                .iter()
                .chain(ecc.iter())
                .fold(0u8, |acc, &b| gf_mul(acc, root) ^ b);
            assert_eq!(syn, 0);
            root = gf_mul(root, 2);
        }

        let url = "http://192.168.1.50:3001/?pair=custos%3A%2F%2Fpair%3Fhost%3Dhost_9f8e7d6c%26pk%3D0123456789abcdef0123456789abcdef%26epoch%3D1%26ticket%3Dtkt1234567890abcdef12345678";
        assert!(url.len() >= 160);
        let (size, mat) = build_qr_matrix(url.as_bytes()).unwrap();
        assert_eq!(size, 49);
        for (fr, fc) in [(0, 0), (0, size - 7), (size - 7, 0)] {
            assert!(
                mat[fr][fc] && mat[fr + 6][fc + 6] && mat[fr + 3][fc + 3] && !mat[fr + 1][fc + 1]
            );
        }
        let svg = render_qr_svg(url).unwrap();
        assert!(
            svg.starts_with("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 57 57\"")
                && svg.ends_with("</svg>")
        );
    }
}
