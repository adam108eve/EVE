"""Exercise a verified format-2 snapshot on an ephemeral Linux PostgreSQL cluster."""
from pathlib import Path
import base64
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime

tables = ['users','hackathons','registrations','submissions','submission_history','announcements','leaderboard_entries','registration_payment_orders','razorpay_webhook_events']
def run(*args,stdin=None):
    return subprocess.run(args,input=stdin,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True).stdout
def sql(query):
    return run('psql','-X','-qAt','-v','ON_ERROR_STOP=1',stdin=query.encode()).decode().strip()
def restore():
    if len(sys.argv) == 2:
        root = Path(sys.argv[1]).resolve(strict=True)
        binaries = root / 'usr/lib/postgresql/16/bin'
        if not (binaries / 'pg_ctl').is_file():
            raise ValueError('Missing PostgreSQL tools')
        os.environ['PATH'] = str(binaries) + ':/usr/bin:/bin'
        os.environ['LD_LIBRARY_PATH'] = str(root / 'usr/lib/x86_64-linux-gnu')
    source = sys.stdin.buffer.read().strip()
    data = json.loads(base64.b64decode(source,validate=True))
    if data.get('version') != 2: raise ValueError()
    # Exclude attachment bytes and identity metadata from the SQL process.
    source = base64.b64encode(json.dumps({t:data[t] for t in tables}).encode())
    with tempfile.TemporaryDirectory(dir='/dev/shm') as temp:
        for name in list(os.environ):
            if name.startswith('PG'): del os.environ[name]
        os.environ.update(PGHOST=temp,PGDATA=temp+'/db',PGDATABASE='postgres',PGUSER=run('id','-un').decode().strip())
        run('initdb','-A','trust','--no-locale','-E','UTF8')
        run('pg_ctl','-l',temp+'/server.log','-o',"-k "+temp+" -h '' -c shared_buffers=8MB -c min_wal_size=32MB -c max_wal_size=64MB -c log_min_error_statement=panic",'-w','start')
        try:
            sql("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;")
            for file in sorted(Path('supabase/migrations').glob('*.sql')):
                run('psql','-X','-q','-v','ON_ERROR_STOP=1','-f',str(file))
            # Archive import only in this brand new, network-disabled cluster.
            # Preserve historical scores/timestamps and keep FK and unique checks.
            queries = ['BEGIN;', 'CREATE TEMP TABLE payload(b text);', 'COPY payload FROM STDIN;',source.decode(),'\\.',
                       "CREATE TEMP TABLE src AS SELECT convert_from(decode(b,'base64'),'UTF8')::jsonb AS v FROM payload;",
                       'ALTER TABLE submissions DISABLE TRIGGER guard_submission_version;']
            for t in tables:
                queries.append(f"INSERT INTO {t} SELECT * FROM jsonb_populate_recordset(null::{t}, (SELECT v->'{t}' FROM src));")
            queries.extend(['ALTER TABLE submissions ENABLE TRIGGER guard_submission_version;', 'COMMIT;'])
            sql('\n'.join(queries))
            for t in tables:
                order = 'id' if t!='razorpay_webhook_events' else 'eventId'
                recovered=json.loads(sql(f"""SELECT coalesce(json_agg(t ORDER BY "{order}"),'[]') FROM {t} t;"""))
                if len(recovered)!=len(data[t]): raise ValueError(t)
                by_id = {item[order]: item for item in recovered}
                for original in data[t]:
                    row = by_id[original[order]]
                    for k,v in original.items():
                        if k not in row or row[k]!=v:
                            if k.endswith('At') and isinstance(v,str) and isinstance(row.get(k),str):
                                if datetime.fromisoformat(v)==datetime.fromisoformat(row[k]):continue
                            raise ValueError(t)
            if sql("""SELECT count(*) FROM registration_payment_orders p LEFT JOIN registrations r USING("userId","hackathonId") WHERE p.status=\'PAID\' AND r.id IS NULL;""")!='0': raise ValueError()
            for file in ['tests/database/history-recovery.sql','tests/database/payment-integrity.sql']:
                run('psql','-X','-v','ON_ERROR_STOP=1','-f',file)
            print('Restored and compared nine application tables.', len(data['registration_payment_orders']),
                  'orders. Payment and history checks passed.')
        finally:
            run('pg_ctl','-m','fast','-w','stop')
if __name__=='__main__':
    os.chdir(Path(__file__).resolve().parent.parent)
    try: restore()
    except Exception as exc:
        print('Restore stopped at line', __import__('traceback').extract_tb(exc.__traceback__)[-1].lineno,type(exc).__name__,getattr(exc,'returncode',''))
        sys.exit(1)
