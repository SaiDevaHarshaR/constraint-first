import json
from gateway import call_model
JUDGE_MODEL = "openrouter/free"
async def evaluate_response(prompt, answer):
    if(prompt == answer):
        return "the evaluated response is correct"
    pass