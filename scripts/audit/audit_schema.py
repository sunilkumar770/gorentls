import os
import glob
import re
import json

migrations = sorted(glob.glob('supabase/migrations/*.sql'))
tables = {}
triggers = []
policies = []

for m in migrations:
    m_name = os.path.basename(m)
    content = open(m, encoding='utf-8', errors='ignore').read()
    
    # Tables
    for match in re.finditer(r'CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\((.*?)\);', content, re.DOTALL | re.IGNORECASE):
        tbl = match.group(1).lower()
        body = match.group(2)
        if tbl not in tables:
            tables[tbl] = {'migration': m_name, 'cols': []}
        for col_line in body.split('\n'):
            col_line = col_line.strip()
            if col_line and not col_line.startswith('--') and not col_line.upper().startswith(('CONSTRAINT', 'PRIMARY', 'FOREIGN', 'CHECK', 'UNIQUE')):
                parts = col_line.split()
                if parts:
                    tables[tbl]['cols'].append(parts[0].replace(',', '').replace('"', ''))

    # Triggers
    for match in re.finditer(r'CREATE\s+TRIGGER\s+([a-zA-Z0-9_]+)\s+(BEFORE|AFTER|INSTEAD\s+OF)\s+([A-Z\s]+?)\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)', content, re.IGNORECASE):
        triggers.append({
            'name': match.group(1),
            'timing': match.group(2),
            'events': match.group(3).strip(),
            'table': match.group(4).lower(),
            'migration': m_name
        })

    # Policies
    for match in re.finditer(r'CREATE\s+POLICY\s+"?([^"]+?)"?\s+ON\s+(?:public\.)?([a-zA-Z0-9_\.]+)\s+(?:AS\s+(?:PERMISSIVE|RESTRICTIVE)\s+)?(?:FOR\s+([A-Z]+))?(?:\s+TO\s+([a-zA-Z0-9_,\s]+))?(?:\s+USING\s*\((.*?)\))?(?:\s+WITH\s+CHECK\s*\((.*?)\))?;', content, re.DOTALL | re.IGNORECASE):
        policies.append({
            'name': match.group(1),
            'table': match.group(2).lower(),
            'for': match.group(3) or 'ALL',
            'to': (match.group(4) or 'public').strip(),
            'migration': m_name
        })

print(f"Discovered {len(tables)} tables, {len(triggers)} triggers, {len(policies)} policies.")
owner_tables = [t for t in tables if any(k in t for k in ['owner', 'user', 'profile', 'listing', 'kyc', 'compliance', 'document', 'bank', 'gst', 'tax', 'booking', 'payment', 'payout'])]
print(f"Owner-domain tables count: {len(owner_tables)}")
for t in sorted(owner_tables):
    print(f" - {t}: {len(tables[t]['cols'])} cols ({tables[t]['migration']})")

summary = {
    'total_tables': len(tables),
    'owner_tables': owner_tables,
    'tables': tables,
    'triggers': triggers,
    'policies': policies
}
os.makedirs('scripts/audit', exist_ok=True)
with open('scripts/audit/schema_audit.json', 'w', encoding='utf-8') as f:
    json.dump(summary, f, indent=2)
print("Saved schema audit to scripts/audit/schema_audit.json")
