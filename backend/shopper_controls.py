"""Shopper preference rules shared by ranking and the profile service."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Literal
from uuid import uuid4


BrowsingContext = Literal["regular", "gift"]
MAX_INTEREST_WEIGHT = 8
GIFT_LIFETIME = timedelta(hours=1)


@dataclass
class ShopperProfile:
    gift_profile_id: str | None = None
    expires_at: datetime | None = None
    revision: int = 0
    reset_at: datetime | None = None
    overrides: dict[str, int] = field(default_factory=dict)
    learning_after: dict[str, datetime | None] = field(default_factory=dict)
    hidden_products: set[str] = field(default_factory=set)

    @classmethod
    def start_gift(cls, now: datetime) -> "ShopperProfile":
        return cls(gift_profile_id=uuid4().hex, expires_at=now + GIFT_LIFETIME)

    @property
    def browsing_context(self) -> BrowsingContext:
        return "gift" if self.gift_profile_id is not None else "regular"

    def set_weight(
        self, category: str, weight: int, *, last_activity_at: datetime | None = None
    ) -> None:
        if type(weight) is not int or not 0 <= weight <= MAX_INTEREST_WEIGHT:
            raise ValueError(f"interest weight must be an integer from 0 to {MAX_INTEREST_WEIGHT}")
        if not self._permits_learning(category, last_activity_at):
            raise ValueError("allow learning and record new activity before changing this interest")
        self.overrides[category] = weight
        self.revision += 1

    def delete_interest(self, category: str) -> None:
        self.overrides.pop(category, None)
        self.learning_after[category] = None
        self.revision += 1

    def allow_learning(self, category: str, now: datetime) -> None:
        if category not in self.learning_after or self.learning_after[category] is not None:
            raise ValueError("only a deleted interest can be reopened for learning")
        self.learning_after[category] = now
        self.revision += 1

    def hide_product(self, product_id: str) -> None:
        if product_id not in self.hidden_products:
            self.hidden_products.add(product_id)
            self.revision += 1

    def reset(self, now: datetime) -> None:
        self.overrides.clear()
        self.hidden_products.clear()
        self.reset_at = now
        self.revision += 1

    def permits_event(
        self,
        category: str | None,
        occurred_at: datetime,
        browsing_context: BrowsingContext,
        gift_profile_id: str | None,
    ) -> bool:
        return (
            browsing_context == self.browsing_context
            and gift_profile_id == self.gift_profile_id
            and self._permits_learning(category, occurred_at)
        )

    def _permits_learning(self, category: str | None, at: datetime | None) -> bool:
        if self.reset_at is not None and (at is None or at <= self.reset_at):
            return False
        if category is None or category not in self.learning_after:
            return True
        consent_at = self.learning_after[category]
        return at is not None and consent_at is not None and at > consent_at
