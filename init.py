from pathlib import Path
import secrets

keys = ['DB_ADMIN','DB_PASS','S3_PASS','WORKER_KEY','EDITOR_PASS','HSE_PASS','CONSULTANT_PASS','AUDITOR_PASS','PACK_KEY']
if not Path('.env').exists():
    with Path('.env').open('x') as env:
        Path('.env').chmod(0o600)
        for key in keys:
            print(key, '=', secrets.token_hex(16), sep='', file=env)

# Independent MFA wrapping key. Do not replace when upgrading a deployment.
env_path=Path('.env')
if not any(line.startswith('MFA_KEY=') for line in env_path.read_text().splitlines()):
    with env_path.open('a') as env:
        print('\nMFA_KEY=' + secrets.token_hex(32), file=env)
env_path.chmod(0o600)
