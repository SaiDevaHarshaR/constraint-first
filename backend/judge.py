import json
from gateway import call_model
JUDGE_MODEL = "openrouter/free"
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
    cm = call_model({model_id}, prompt)
    if(cm.answer == answer):
        return "The evaluated response is correct!"
    else:
        return "The evaluated response is wrong!"