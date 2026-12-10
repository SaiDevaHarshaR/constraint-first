import json
from gateway import call_model
JUDGE_MODEL = "openrouter/free"

from pydantic import BaseModel, Field

class JudgeResult(BaseModel):
    correctness: float = Field(ge=0, le=10)
    relevance: float = Field(ge=0, le=10)
    completeness: float = Field(ge=0, le=10)
    clarity: float = Field(ge=0, le=10)
    instruction_following: float = Field(ge=0, le=10)
    reasoning: str
async def evaluate_response(prompt, answer):
    judge_prompt = f"""
    Evaluate the candidate answer to the given question.
    Question:
    {prompt}
    Candidate answer:
    {answer}
    Score each criterion from 0 to 10:
    - Correctness
    - Relevance
    - Completeness
    - Clarity
    - Instruction following
    Return only valid JSON with these keys:
    correctness, relevance, completeness,
    clarity, instruction_following, reasoning.
    """
    result = await call_model(JUDGE_MODEL, judge_prompt)
    data = json.loads(result["answer"])
    return data