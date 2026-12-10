"""Safe diagnostics that never return keys, raw provider payloads or prompts."""
from __future__ import annotations


class ServiceError(Exception):
    def __init__(self, code: str, message: str, hint: str = '', *, http_status: int = 502,
                 retry_after: float | None = None, usage: dict | None = None):
        super().__init__(message)
        self.code, self.message, self.hint = code, message, hint
        self.http_status, self.retry_after = http_status, retry_after
        self.usage = usage or {}

    def public(self) -> dict:
        result = {'code': self.code, 'message': self.message, 'hint': self.hint,
                  'http_status': self.http_status}
        if self.retry_after is not None:
            result['retry_after'] = self.retry_after
        return result


def unexpected_error() -> ServiceError:
    return ServiceError('unexpected_error', 'The request could not be completed.',
                        'Check the local backend log and retry this operation.')
