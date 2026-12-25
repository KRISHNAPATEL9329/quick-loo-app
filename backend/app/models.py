from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class GeoJSONPoint(BaseModel):
    type: Literal["Point"] = "Point"
    coordinates: List[float] = Field(..., min_length=2, max_length=2)  # [longitude, latitude]


class RestroomCreate(BaseModel):
    name: str
    address: str
    is_clean: bool = True
    is_accessible: bool = True
    location: Optional[GeoJSONPoint] = None


class RestroomSlots(BaseModel):
    men: int = Field(default=0, ge=0, le=100)
    ladies: int = Field(default=0, ge=0, le=100)
    child: int = Field(default=0, ge=0, le=100)


class RestroomListingUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    address: Optional[str] = Field(default=None, min_length=1, max_length=240)
    city: Optional[str] = Field(default=None, min_length=1, max_length=80)
    base_fee: Optional[float] = Field(default=None, ge=0, le=10000)
    is_free: Optional[bool] = None
    hygiene: Optional[str] = Field(default=None, min_length=1, max_length=120)
    status: Optional[str] = None
    timings: Optional[str] = Field(default=None, max_length=120)
    facilities: Optional[List[str]] = None
    amenities: Optional[List[str]] = None
    slots: Optional[RestroomSlots] = None
    is_accessible: Optional[bool] = None
    hygiene_rating: Optional[float] = Field(default=None, ge=1, le=5)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)


class TokenRequestCreate(BaseModel):
    restroom_id: str = Field(..., min_length=1)
    user_name: str = Field(default="Guest", min_length=1)
    user_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    user_lon: Optional[float] = Field(default=None, ge=-180, le=180)
    category: Literal["men", "ladies", "child"] = "men"


class SmartTokenBookRequest(BaseModel):
    hotel_id: Optional[str] = Field(default=None, min_length=1)
    restroom_id: Optional[str] = Field(default=None, min_length=1)
    user_name: str = Field(default="Guest", min_length=1)
    user_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    user_lon: Optional[float] = Field(default=None, ge=-180, le=180)
    category: Literal["men", "ladies", "child"] = "men"


class TokenDecision(BaseModel):
    decision: Literal["APPROVED", "REJECTED", "CHECKED_IN", "COMPLETED"]
    manager_note: Optional[str] = None
    restroom_id: Optional[str] = None


class RestroomFeedbackCreate(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    tags: List[str] = Field(default_factory=list, max_length=10)
    comment: Optional[str] = Field(default=None, max_length=400)
    token_id: Optional[str] = Field(default=None)
    user_name: Optional[str] = Field(default="Guest", max_length=80)
