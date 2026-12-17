from pydantic import BaseModel, ConfigDict


class StrictModel(BaseModel):
    """Reject undeclared fields and preserve document text exactly as supplied."""

    model_config = ConfigDict(extra="forbid", strict=True)
