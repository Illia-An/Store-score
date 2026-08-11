# Handoff — v2 TTS Process Validation

> Единый пакет для передачи другому агенту / коллеге.  
> Sign-off: **2026-07-21** · Status: **ЗАКРЫТ**  
> Repo: https://github.com/Illia-An/Data_Understanding_before_Decision_Making_v2

Собирает: `V2_VALIDATION_REPORT.md` + summaries `04 → 05e → 06g → 07f → 09a`.

---

## 1. Контекст проекта

| Параметр | Значение |
|----------|----------|
| Цель v2 | Process validation фреймворка (не «новый EDA») |
| Метрика | **TTS** = `avg_serve_time_minutes` (минуты, **ниже = лучше**) |
| Зерно | ресторан × месяц, `StoreID < 500` |
| Источник | `dbo.T_KPITrendAlerts` → `load_store_month_kpis()` (SELECT only) |
| Цикл | Block 0 → **A** → **B** → **C** → **D1** |
| Канон | `notebooks/tts_cycle_v2.ipynb` |
| Зеркало | `presentation/` |
| Out of scope | D2–D3, EXECUTIVE/Slidev, `08-*`, корреляции, другие KPI |

**KPI в датасете (анализ только TTS):**

| Поле в БД | Столбец |
|-----------|---------|
| `%5` | `5Percent` |
| `avg_serve_time_minutes` | **TTS** |
| `svc_accuracy_dlvry` | `CustIssueDelivery` |
| `svc_accuracy_wo_dlvry` | `CustIssueCounter` |

---

## 2. Sign-off / Validation Report

### Method coverage

| Метрика | Значение |
|---------|----------|
| Узлов в METHOD_REGISTRY (in-scope) | **21** (05a–05e, 06a–06i, 06g, 07a–07f, 09a) |
| Pass validator (ноутбук + mirror) | **21** + паспорт 00–04 |
| Агент без правок | 05a–07e, 06a–06i, 06h, 01–02, 04 markdown |
| Human override | **06g** trust; пороги **B3b** (0.4 min); **D1** spot-check list |

### Техническая валидация

- [x] METHOD_REGISTRY заполнен
- [x] Каждый in-scope `.md`: ## Метод + ## Критерий
- [x] Validator: код с markdown-методом перед code cell
- [x] `uv run python scripts/verify_notebook_kernel.py` — OK
- [x] Assets: 12 PNG в `presentation/assets/`

### Содержательная валидация (v2 vs v1)

| Вывод | v2 | v1 | Match |
|-------|-----|-----|-------|
| rows / stores | 8402 / 245 | 8402 / 245 | ✓ |
| TTS NaN | 0.12%, 6 stores | 0.12%, 6 | ✓ |
| dupes зерна | 0 | 0 | ✓ |
| 1–99% TTS | 2.33–9.16 | ~2.35–9.16 | ~✓ |
| Store 256 peak | 78.8 | 78.8 | ✓ |
| joint clean mean | 5.136 | ~5.1 | ✓ |
| max monthly shift | **0.395** ≤ 0.4 | ~0.4 | ✓ |
| network trend | 5.5 → 4.2 | 5.5 → 4.4 | ~✓ |
| D1 mass repair | **No** | No | ✓ |

### Делегирование (факт v2)

| Этап | Человек | Агент |
|------|---------|-------|
| METHOD_REGISTRY | утверждение | черновик + fill |
| Код по методу | review | ● |
| 06g / D1 verdict | ● | ○ |
| Mirror presentation | review | ● |
| Validator | совместно | ● |

---

## 3. Выводы по маршруту коллеги (04 → 05e → 06g → 07f → 09a)

### 3.1 Block 0 — рамка

| Параметр | Значение |
|----------|----------|
| Метрика | TTS (минуты, **ниже = лучше**) |
| Зерно | ресторан × месяц, `StoreID < 500` |
| Scope | Block 0 → A → B → C → D1 |
| Масштаб | 8402 rows, 245 stores, 37 months (2023-07 – 2026-07) |
| Вопрос | Что за данные TTS и можно ли им доверять? |

Источник: `presentation/04-block-0-session-frame.md`

---

### 3.2 Level A — Map

1. **Единица:** ресторан × месяц; TTS в минутах; зерно без dupes.
2. **Масштаб:** 245 ресторанов; 37 месяцев (2023-07 — 2026-07); StoreID < 500.
3. **Смысл:** ниже = лучше; bulk ~4–6 min (mean ~5.19).
4. **Ограничения:** TTS NaN 0.12% (6 точек); max 78.8; 60 ресторанов с укороченной историей.

Карта достаточна для Level B.

Источник: `presentation/05-level-a-map/05e-level-a-summary-tts.md`

---

### 3.3 Level B — Trust

**Verdict: можно Level C (TRUST)**

| Блок | Итог |
|------|------|
| B1 | NaN/tails/gaps локальны (6 NaN stores / 10 rows, 166 tails, 60 short history) |
| B2 | Repeaters 265/277/211/183; 185 full coverage — не «вся сеть» |
| B3b | 5.196 → 5.136 min; max shift **0.395** ≤ 0.4 ✓ |

**Caveats (не blockers):** Store 256/78.8, 6 NaN stores, short histories — spot checks, не impute.

Доп. факты outliers:

- min / max: 1.04 / 78.8
- 1–99%: 2.33 / 9.16
- Пик: Store **256 / 78.8** (Mar 2026)
- top hi repeaters: 265(10), 277(8), 152(7), 207(6)

Источники: `presentation/06-level-b-trust/06g-b-summary-trust.md`, `06c-b1b-outliers.md`

---

### 3.4 Level C — Patterns

| Вопрос | Ответ |
|--------|-------|
| Что типично? | **~5 min** (bulk 4–6) |
| Тренд? | **Ускорение** 5.5 → 4.2 (2023-07 → 2026-07) |
| Spread? | Store means **2.25–8.21** min |
| Rule vs exception? | **~98%** без хвостов; outliers 265/277/211/183 |

**Вывод:** система ~5 min и ускоряется; риск в spread и stable exceptions, не в среднем по сети.

Источник: `presentation/07-level-c-patterns/07f-c-summary.md`

---

### 3.5 D1 — Data repair

**NO mass repair.** `systemic_repair_needed: False`

| # | Spot check | Действие |
|---|------------|----------|
| 1 | 10 NaN, 6 stores (35, 62, 131, 186, 199, 254) | проверить загрузку KPI |
| 2 | Store **256 / 78.8** (Mar 2026) | outlier в источнике |
| 3 | ~60 stores short history | caveat при сравнении |

Источник: `presentation/09-level-d-action/09a-d1-data-repair.md`

---

## 4. Особенности метрики TTS (для следующих циклов)

| Аспект | TTS |
|--------|-----|
| Direction | **lower_is_better** |
| Unit | minutes |
| «Плохой» хвост | **upper** (медленно) |
| Тренд «лучше» | ↓ снижение |
| NaN (v2) | 0.12% (не ноль) |
| Типичный якорь | ~5 min; band 4–6 |

**Не копировать в 5Percent / v3 без пересчёта:** Store 256, 0.4 min, ~5 min, band 4–6, список NaN-stores TTS.

---

## 5. Ключевые файлы проекта

| Файл | Роль |
|------|------|
| `V2_VALIDATION_REPORT.md` | sign-off |
| `METHOD_REGISTRY.md` | процедуры + критерии |
| `NOTEBOOK_KNOWLEDGE_REGISTRY.md` | контракт процесса |
| `notebooks/tts_cycle_v2.ipynb` | канон |
| `presentation/` | зеркало |
| `src/db/load.py` | загрузка KPI |
| `scripts/verify_notebook_kernel.py` | проверка полного прогона |

Маршрут коллеги: `presentation/README.md` → 04 → 05e → 06g → 07f → 09a.

---

## 6. Следующий шаг (вне scope этого handoff)

- v3: вторая метрика (`5Percent`) — тот же цикл, metric override, **не** копировать TTS-выводы.
- Режим v3 (план владельца): controlled process — gate после уровней / узлов.

---

## 7. Короткий бриф для агента-получателя

```
Проект v2 TTS process validation ЗАКРЫТ (2026-07-21).

Данные: 8402×245 stores×37 months; TTS минуты, ниже=лучше;
NaN 0.12%; mean ~5.19; тренд 5.5→4.2; TRUST (B3b shift 0.395≤0.4);
D1: NO mass repair; spot: Store 256/78.8, 6 NaN stores, short history.

Канон: notebooks/tts_cycle_v2.ipynb + presentation/.
Не менять v2 baseline без явного запроса владельца.
```
