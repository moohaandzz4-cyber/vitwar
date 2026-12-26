#!/usr/bin/env python3
"""Seed Vitwar data into Firestore (project mohand-e526f) + create staff logins.
Reads the menu exported from public/js/menu-data.js at /tmp/menu.json.
Writes staff credentials to /tmp/vitwar_creds.json (never printed).
"""
import json, os, secrets, string, urllib.request, urllib.parse, base64, time, subprocess, sys

SA = json.load(open('/home/sandbox/.vault/firebase-service-account-c-rancho-09577e/password'))
PROJECT = 'mohand-e526f'
DB = '(default)'
BASE = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/{urllib.parse.quote(DB)}/documents'
DOCROOT = f'projects/{PROJECT}/databases/{DB}/documents'

def b64(b): return base64.urlsafe_b64encode(b).rstrip(b'=').decode()

def token():
    now = int(time.time())
    hdr = b64(json.dumps({"alg": "RS256", "typ": "JWT", "kid": SA['private_key_id']}).encode())
    clm = b64(json.dumps({"iss": SA['client_email'],
                          "scope": "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase https://www.googleapis.com/auth/identitytoolkit",
                          "aud": SA['token_uri'], "iat": now, "exp": now + 3600}).encode())
    signing = hdr + "." + clm
    open('/tmp/_s', 'w').write(signing)
    open('/tmp/_k.pem', 'w').write(SA['private_key'])
    sig = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', '/tmp/_k.pem', '/tmp/_s'], capture_output=True).stdout
    jwt = signing + "." + b64(sig)
    body = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": jwt}).encode()
    return json.load(urllib.request.urlopen(urllib.request.Request(SA['token_uri'], data=body)))['access_token']

TOK = token()

def api(method, url, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json'})
    try:
        return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode())

def val(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, str): return {'stringValue': v}
    if isinstance(v, list): return {'arrayValue': {'values': [val(x) for x in v]}}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: val(x) for k, x in v.items()}}}
    raise TypeError(type(v))

def doc_writes(coll, docs, create_only=False):
    out = []
    for doc_id, fields in docs.items():
        w = {'update': {'name': f'{DOCROOT}/{coll}/{doc_id}', 'fields': {k: val(v) for k, v in fields.items()}}}
        if create_only:
            w['currentDocument'] = {'exists': False}
        out.append(w)
    return out

def commit(writes):
    for i in range(0, len(writes), 300):
        r = api('POST', f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/{urllib.parse.quote(DB)}/documents:commit',
                {'writes': writes[i:i + 300]})
        if 'error' in r:
            print('COMMIT ERROR', json.dumps(r)[:800]); sys.exit(1)
    return True

menu = json.load(open('/tmp/menu.json'))
cats, items, extras, branches = menu['CATEGORIES'], menu['ITEMS'], menu['EXTRAS'], menu['BRANCHES']
catname = {c['id']: c['ar'] for c in cats}

# ---- menu ----
cat_docs = {}
for i, c in enumerate(cats):
    cat_docs[c['id']] = {'ar': c['ar'], 'en': c['en'], 'img': c.get('img', ''), 'order': i, 'tag': c.get('tag', '')}

POOL = {
    'waffles': ['w1.webp', 'w2.webp', 'w3.webp', 'cat-waffles.webp'],
    'casseroles': ['cat-casseroles.webp', 'c2.webp', 'c3.webp'],
    'brownies': ['b2.webp', 'cat-brownies.webp', 'b3.webp'],
    'konafa': ['cat-konafa.webp', 'k2.webp', 'k3.webp'],
    'mini': ['cat-mini.webp', 'm2.webp', 'm3.webp'],
    'miniclassic': ['cat-mini-classic.webp', 'm2.webp'],
    'classic': ['cat-classic.webp', 'w1.webp'],
    'cheesecake': ['cat-cheesecake.webp', 'ck2.webp'],
    'drinks': ['cat-drinks.webp'],
    'extras': ['cat-extras.webp'],
}
seen_cat = {}
item_docs = {}
for i, it in enumerate(items):
    pool = POOL.get(it['cat'], ['cat-waffles.webp'])
    k = seen_cat.get(it['cat'], 0)
    seen_cat[it['cat']] = k + 1
    img = pool[k % len(pool)]
    item_docs[it['id']] = {
        'cat': it['cat'], 'catName': catname.get(it['cat'], it['cat']),
        'ar': it['ar'], 'en': it.get('en', ''), 'desc': it.get('desc', ''),
        'sizes': it['sizes'], 'choices': it.get('choices', []),
        'tags': it.get('tags', []), 'available': True, 'order': i,
        'img': img
    }

branch_docs = {
    'first': {'ar': 'التجمع الأول', 'en': 'First Settlement', 'phone': '01066403999',
              'address': 'التجمع الأول، القاهرة الجديدة', 'open': True, 'order': 0},
    'fifth': {'ar': 'التجمع الخامس', 'en': '5th Settlement', 'phone': '01080802914',
              'address': 'التجمع الخامس، القاهرة الجديدة', 'open': True, 'order': 1},
}

settings = {'brand': 'Vitwar', 'instapay': '', 'vodafone': '', 'deliveryFee': 0,
            'hours': '', 'updatedAt': int(time.time() * 1000), 'extras': extras}

writes = []
writes += doc_writes('vitwar_cats', cat_docs)
writes += doc_writes('vitwar_menu', item_docs)
writes += doc_writes('vitwar_branches', branch_docs)
writes += doc_writes('vitwar_settings', {'app': settings})
writes += doc_writes('vitwar_counters', {'orders': {'next': 1001}})
commit(writes)
print('menu docs:', len(item_docs), 'cats:', len(cat_docs))

# ---- staff accounts ----
def mkpass(n=14):
    alpha = string.ascii_letters + string.digits
    return ''.join(secrets.choice(alpha) for _ in range(n))

staff = [
    ('owner@vitwar.local', 'Mohand (owner)', 'owner', None),
    ('first@vitwar.local', 'فرع التجمع الأول', 'admin', 'first'),
    ('fifth@vitwar.local', 'فرع التجمع الخامس', 'admin', 'fifth'),
]
creds = {}
staff_writes = {}
for email, name, role, branch in staff:
    pw = mkpass()
    r = api('POST', f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts',
            {'email': email, 'password': pw, 'displayName': name})
    uid = r.get('localId')
    if not uid:
        # already exists -> look up
        look = api('POST', f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:lookup', {'email': [email]})
        uid = look['users'][0]['localId']
        upd = api('POST', f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:update',
                  {'localId': uid, 'password': pw})
    creds[email] = {'password': pw, 'uid': uid, 'role': role, 'branch': branch}
    staff_writes[uid] = {'email': email, 'name': name, 'role': role, 'branchId': branch,
                         'createdAt': int(time.time() * 1000)}

# his own Google account as owner
staff_writes['qM3uuZMg8bWAIKCZ6XliQJ9l9492'] = {
    'email': 'moohaandzz4@gmail.com', 'name': 'Mohand', 'role': 'owner', 'branchId': None,
    'createdAt': int(time.time() * 1000)}

commit(doc_writes('vitwar_staff', staff_writes))
json.dump(creds, open('/tmp/vitwar_creds.json', 'w'), ensure_ascii=False, indent=1)
os.chmod('/tmp/vitwar_creds.json', 0o600)
print('staff docs:', len(staff_writes), 'creds saved to /tmp/vitwar_creds.json')
