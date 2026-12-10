import json
from gateway import call_model
JUDGE_MODEL = "openrouter/free"
async def evaluate_response(prompt, answer):
    if(prompt == answer):
        return "The evaluated response is correct!"
    else:
        return "The evaluated response is wrong!"