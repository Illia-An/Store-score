from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class AppError:
    """Structured error payload for API and UI consumers."""

    error: str
    message: str
    details: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class InsufficientDataError(Exception):
    """Raised when baseline or planning input data is not sufficient."""

    def __init__(self, app_error: AppError):
        self.app_error = app_error
        super().__init__(app_error.message)


@dataclass
class DataReadiness:
    """Result of validating whether data is sufficient for planning."""

    ready: bool
    code: str | None = None
    message: str | None = None
    details: dict[str, Any] = field(default_factory=dict)

    def to_app_error(self) -> AppError:
        return AppError(error=self.code or "INSUFFICIENT_DATA", message=self.message or "", details=self.details or None)

    def raise_if_not_ready(self) -> None:
        if not self.ready:
            raise InsufficientDataError(self.to_app_error())
