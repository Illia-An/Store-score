import pytest

from models.metrics import (
    DEFAULT_METRIC_ID,
    FIVE_PERCENT,
    METRICS,
    MetricAggregation,
    MetricDirection,
    MetricSpec,
    TTS,
    get_metric,
    register_metric,
)


def test_direction_enum_values():
    assert MetricDirection.HIGHER_IS_BETTER.value == "higher_is_better"
    assert MetricDirection.LOWER_IS_BETTER.value == "lower_is_better"
    assert set(MetricDirection) == {
        MetricDirection.HIGHER_IS_BETTER,
        MetricDirection.LOWER_IS_BETTER,
    }


def test_aggregation_enum_values():
    assert MetricAggregation.WEIGHTED.value == "weighted"
    assert MetricAggregation.MEAN.value == "mean"
    assert set(MetricAggregation) == {
        MetricAggregation.WEIGHTED,
        MetricAggregation.MEAN,
    }


def test_five_percent_matches_current_planner_defaults():
    assert FIVE_PERCENT.id == "five_percent"
    assert FIVE_PERCENT.display_name == "5%"
    assert FIVE_PERCENT.unit == "%"
    assert FIVE_PERCENT.direction is MetricDirection.HIGHER_IS_BETTER
    assert FIVE_PERCENT.aggregation is MetricAggregation.MEAN
    assert FIVE_PERCENT.default_monthly_cap == 4.0
    assert FIVE_PERCENT.floor == 0.0
    assert FIVE_PERCENT.ceiling == 100.0
    assert FIVE_PERCENT.column == "5Percent"
    assert FIVE_PERCENT.default_target == 75.0
    assert FIVE_PERCENT.weighting_label() == "equal"


def test_registry_contains_five_percent_and_tts():
    assert DEFAULT_METRIC_ID == "five_percent"
    assert set(METRICS.keys()) == {"five_percent", "tts"}
    assert METRICS["five_percent"] is FIVE_PERCENT


def test_get_metric_returns_registered_spec():
    assert get_metric("five_percent") is FIVE_PERCENT


def test_get_metric_unknown_raises():
    with pytest.raises(KeyError, match="Unknown metric id"):
        get_metric("not_a_real_metric")


def test_register_metric_rejects_duplicate_without_replace():
    with pytest.raises(ValueError, match="already registered"):
        register_metric(FIVE_PERCENT)


def test_register_metric_replace_and_cleanup():
    stub = MetricSpec(
        id="stub_metric",
        display_name="Stub",
        unit="u",
        direction=MetricDirection.LOWER_IS_BETTER,
        aggregation=MetricAggregation.WEIGHTED,
        default_monthly_cap=1.0,
        floor=0.0,
        ceiling=10.0,
        column="StubCol",
        default_target=5.0,
    )
    try:
        register_metric(stub)
        assert get_metric("stub_metric") is stub

        replacement = MetricSpec(
            id="stub_metric",
            display_name="Stub2",
            unit="u",
            direction=MetricDirection.HIGHER_IS_BETTER,
            aggregation=MetricAggregation.MEAN,
            default_monthly_cap=2.0,
            floor=1.0,
            ceiling=9.0,
            column="StubCol2",
            default_target=6.0,
        )
        register_metric(replacement, replace=True)
        assert get_metric("stub_metric").display_name == "Stub2"
    finally:
        METRICS.pop("stub_metric", None)

    assert "stub_metric" not in METRICS


def test_tts_spec_is_registered_but_lower_better():
    assert get_metric("tts") is TTS
    assert TTS.column == "TTS"
    assert TTS.direction is MetricDirection.LOWER_IS_BETTER
    assert TTS.unit == "min"
    assert TTS.aggregation is MetricAggregation.MEAN


def test_planning_params_defaults_come_from_five_percent():
    from models.types import PlanningParams

    params = PlanningParams()
    assert params.metric_id == FIVE_PERCENT.id
    assert params.target_score == FIVE_PERCENT.default_target
    assert params.max_monthly_improve == FIVE_PERCENT.default_monthly_cap
