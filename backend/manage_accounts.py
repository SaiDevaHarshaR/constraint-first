"""Run from backend with the same storage directory as the web service."""
import argparse
from dotenv import load_dotenv
from pathlib import Path
load_dotenv(Path(__file__).with_name('.env'))
import accounts
p=argparse.ArgumentParser(); sub=p.add_subparsers(dest='command',required=True)
sub.add_parser('invite'); plan=sub.add_parser('plan'); plan.add_argument('username'); plan.add_argument('plan',choices=['free','pro'])
a=p.parse_args()
if a.command=='invite': print(accounts.new_invite())
else: accounts.set_plan(a.username,a.plan);print('Plan updated. No payment was processed.')
