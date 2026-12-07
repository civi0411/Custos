# Custos Documentation Internationalization (i18n)

> **Canonical Source:** [`../../README.md`](../../README.md) · **Docs Hub:** [`../README.md`](../README.md)

This directory hosts localized editions of the Custos `README.md`. All localized files share the same dark/light adaptive visuals in [`../assets/`](../assets/) and remain strictly aligned with the SADE specification (`Custos.md`).

---

## Available Localizations

| Language | Code | Document | Status |
| :--- | :--- | :--- | :--- |
| **English** | `en` | [`../../README.md`](../../README.md) | Canonical Source of Truth |
| **Tiếng Việt** | `vi` | [`README.vi.md`](README.vi.md) | Synchronized (SADE) |
| **Deutsch** | `de` | [`README.de.md`](README.de.md) | Synchronized (SADE) |
| **简体中文** | `zh-CN` | [`README.zh.md`](README.zh.md) | Synchronized (SADE) |
| **日本語** | `ja` | [`README.ja.md`](README.ja.md) | Synchronized (SADE) |
| **한국어** | `ko` | [`README.ko.md`](README.ko.md) | Synchronized (SADE) |
| **Español** | `es` | [`README.es.md`](README.es.md) | Synchronized (SADE) |

---

## Canonical Terminology Glossary

| English (Canonical) | Tiếng Việt | Deutsch | 简体中文 | 日本語 | 한국어 | Español |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Durable Task** | Tác vụ bền vững | Persistente Aufgabe | 持久化任务 | 永続タスク | 지속성 태스크 | Tarea persistente |
| **Action Intent** | Ý định hành động | Handlungsabsicht | 动作意图 | アクション意図 | 작업 제안 | Intención de acción |
| **Execution Permit** | Giấy phép thực thi | Ausführungsschein | 执行许可凭证 | 実行許可証 | 실행 허가증 | Permiso de ejecución |
| **Evidence** | Bằng chứng kiểm chứng | Evidenz / Nachweis | 客观实证 | 客観的実証 | 객관적 증거 | Evidencia objetiva |
| **Workbench** | Workbench chuyên biệt | Workbench | 工作台 | ワークベンチ | 워크벤치 | Workbench |
| **Boss (Coordinator)** | Boss (Điều phối duy nhất) | Boss (Koordinator) | 单例 Boss | シングルトン Boss | 싱글톤 Boss | Boss (Coordinador) |
| **On-Demand Bot** | Bot theo nhu cầu | On-Demand-Bot | 按需 Bot | オンデマンド Bot | 온디맨드 Bot | Bot bajo demanda |
| **Local-First** | Ưu tiên cục bộ | Local-First | 本地优先 | ローカルファースト | 로컬 우선 | Prioridad local |
| **Human-Governed** | Con người làm chủ | Vom Menschen gesteuert | 人类主导 | 人間主導 | 인간 주도 | Gobernado por humanos |

---

## Localization Rules

1. **SSOT Alignment:** Every translation mirrors the structure and invariants of root [`../../README.md`](../../README.md).
2. **Shared Adaptive Visuals:** Reference `../assets/banner-dark.png`, `../assets/banner.png`, `../assets/demo-studio.gif`, and `../assets/demo-team.gif`.
3. **Relative Paths:** Links to root files (`Cargo.toml`, `Custos.md`, `platform/`) use `../../`; links to sibling `docs/` suites (`architecture/`, `development/`, `reference/`) use `../`.
4. **Switcher Bar:** Keep the language switcher bar in canonical order: `EN · VI · DE · ZH · JA · KO · ES`.
