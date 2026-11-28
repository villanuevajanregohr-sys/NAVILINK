import json
import os
import re
import math
import secrets
import sqlite3
import urllib.parse
import urllib.request
from functools import wraps

from flask import Flask, abort, g, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

BASE = os.path.dirname(os.path.abspath(__file__))
DATABASE = os.path.join(BASE, 'navilink.db')
PAGE = 'NAVILINK-na-dating-CAMPUS.html'
GUEST_PASSWORD = 'guest123'
STATUS = ('Enrolled', 'On leave', 'Dropped')
SESSIONS = {}  


app = Flask(__name__, static_folder=None)


HASH = 'pbkdf2:sha256:100000'  


def seed_accounts(conn):
    """Load the mock accounts from accounts.json. Missing accounts are added, and accounts left over from an
    older version of the app (plaintext or differently hashed passwords) are repaired."""
    path = os.path.join(BASE, 'accounts.json')
    if not os.path.exists(path):
        print('WARNING: accounts.json not found next to newfile.py - nobody will be able to log in.')
        return
    with open(path, encoding='utf-8') as f:
        accounts = json.load(f)
    gone = {r[0] for r in conn.execute('SELECT username FROM removed_accounts')}  # deleted by an admin: never re-seed
    for role, rows in accounts.items():
        for a in rows:
            if a['username'] in gone:
                continue
            extra = json.dumps({k: v for k, v in a.items() if k not in ('username', 'password', 'name')})
            row = conn.execute('SELECT password, role FROM users WHERE username=?', (a['username'],)).fetchone()
            if row is None:
                conn.execute('INSERT INTO users (username, password, role, name, details) VALUES (?,?,?,?,?)',
                             (a['username'], generate_password_hash(a['password'], method=HASH), role, a['name'], extra))
            elif row[1] != role or not str(row[0]).startswith(HASH + '$'):
                conn.execute('UPDATE users SET password=?, role=?, name=?, details=? WHERE username=?',
                             (generate_password_hash(a['password'], method=HASH), role, a['name'], extra, a['username']))
            if role == 'student':
                conn.execute('INSERT OR IGNORE INTO students (student_id, name, program, status) VALUES (?,?,?,?)',
                             (a['id'], a['name'], a['program'], 'Enrolled'))


def init_db():
    conn = sqlite3.connect(DATABASE)
    conn.executescript('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
            role TEXT NOT NULL, name TEXT NOT NULL, details TEXT);
        CREATE TABLE IF NOT EXISTS encrypted_vault (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL, ciphertext TEXT NOT NULL,
            salt TEXT NOT NULL, iv TEXT NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS announcements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            text TEXT NOT NULL, created TEXT DEFAULT (date('now','localtime')));
        CREATE TABLE IF NOT EXISTS students (
            student_id TEXT PRIMARY KEY, name TEXT NOT NULL,
            program TEXT NOT NULL, status TEXT NOT NULL,
            year_level TEXT NOT NULL DEFAULT '', guardian TEXT NOT NULL DEFAULT '',
            contact TEXT NOT NULL DEFAULT '');
        CREATE TABLE IF NOT EXISTS schedules (
            username TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS routes (
            id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT,
            src TEXT, dst TEXT, algo TEXT, meters INTEGER,
            at TEXT DEFAULT (datetime('now','localtime')));
        CREATE TABLE IF NOT EXISTS activity (
            id INTEGER PRIMARY KEY AUTOINCREMENT, msg TEXT NOT NULL,
            actor TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '',
            at TEXT DEFAULT (datetime('now','localtime')));
        CREATE TABLE IF NOT EXISTS removed_accounts (username TEXT PRIMARY KEY);
    ''')
    have = {r[1] for r in conn.execute('PRAGMA table_info(activity)')}
    for col in ('actor', 'role'):  # older databases: add who did it
        if col not in have:
            conn.execute(f"ALTER TABLE activity ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
    have = {r[1] for r in conn.execute('PRAGMA table_info(students)')}
    for col in ('year_level', 'guardian', 'contact'):  
        if col not in have:
            conn.execute(f"ALTER TABLE students ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
    seed_accounts(conn)
    conn.commit()
    conn.close()


def db():
    if 'db' not in g:
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    conn = g.pop('db', None)
    if conn:
        conn.close()


def log(msg, actor=None, role=None):
    """Write one line to the system log with WHO did it. Uses the logged-in user unless actor is given."""
    user = g.get('user')
    if actor is None and user:
        actor, role = user['username'], user['role']
        if role == 'guest':
            actor = 'guest (' + user['name'] + ')'
    db().execute('INSERT INTO activity (msg, actor, role) VALUES (?,?,?)', (msg, actor or 'system', role or ''))


def auth(*roles):
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **k):
            user = SESSIONS.get(token())
            if not user:
                return jsonify(success=False, message='Please log in again.'), 401
            if roles and user['role'] not in roles:
                return jsonify(success=False, message='Not allowed for your role.'), 403
            g.user = user
            return fn(*a, **k)
        return wrapper
    return deco


def body():
    return request.get_json(silent=True) or {}


def token():
    return request.headers.get('Authorization', '')[7:]


@app.errorhandler(Exception)
def on_error(e):
    if isinstance(e, HTTPException):
        return e
    app.logger.exception(e)
    return jsonify(success=False, message=f'Server error: {e}'), 500


@app.get('/')
def index():
    return send_from_directory(BASE, PAGE)


@app.get('/<path:name>')
def site_files(name):
    """Serve only the page .html files and the css/ and js/ folders - never the database or source."""
    top = name.split('/')[0]
    if (top in ('css', 'js') and name.endswith(('.css', '.js'))) or ('/' not in name and name.endswith('.html')):
        return send_from_directory(BASE, name)
    abort(404)


@app.post('/api/login')
def api_login():
    d = body()
    role, pw = d.get('role'), d.get('password', '')
    if role == 'guest':
        name = (d.get('name') or '').strip()
        if not name or pw != GUEST_PASSWORD:
            log('Failed login attempt as guest', actor='guest (' + name[:40] + ')', role='guest')
            db().commit()
            return jsonify(success=False, message='Wrong guest name or password.'), 401
        user = {'username': 'guest', 'role': 'guest', 'name': name, 'details': {}}
    else:
        row = db().execute('SELECT * FROM users WHERE username=? AND role=?',
                           ((d.get('username') or '').strip().lower(), role)).fetchone()
        if not row or not check_password_hash(row['password'], pw):
            log(f'Failed login attempt as {role}', actor=(d.get('username') or '').strip().lower()[:40], role=str(role)[:20])
            db().commit()
            return jsonify(success=False, message='Invalid username or password'), 401
        user = {'username': row['username'], 'role': row['role'], 'name': row['name'],
                'details': json.loads(row['details'] or '{}')}
    token = secrets.token_urlsafe(32)
    SESSIONS[token] = user
    g.user = user
    log('Logged in')
    db().commit()
    return jsonify(success=True, token=token, user=user)


@app.post('/api/logout')
@auth()
def api_logout():
    log('Logged out')
    db().commit()
    SESSIONS.pop(token(), None)
    return jsonify(success=True)


@app.get('/api/events')
@auth()
def get_events():
    rows = db().execute('SELECT id, ts, title, detail FROM events ORDER BY ts').fetchall()
    return jsonify(events=[dict(r) for r in rows])


@app.post('/api/events')
@auth('admin')
def add_event():
    d = body()
    title, ts, detail = (d.get(k, '').strip() for k in ('title', 'ts', 'detail'))
    if not (title and ts and detail):
        return jsonify(success=False, message='Missing data'), 400
    cur = db().execute('INSERT INTO events (ts, title, detail) VALUES (?,?,?)', (ts, title, detail))
    log('Event created: ' + title)
    db().commit()
    return jsonify(success=True, event={'id': cur.lastrowid, 'ts': ts, 'title': title, 'detail': detail})


@app.get('/api/announcements')
@auth()
def get_anns():
    rows = db().execute('SELECT id, text, created AS date FROM announcements ORDER BY id DESC').fetchall()
    return jsonify(announcements=[dict(r) for r in rows])


@app.post('/api/announcements')
@auth('admin')
def add_ann():
    text = (body().get('text') or '').strip()
    if not text:
        return jsonify(success=False, message='Missing data'), 400
    db().execute('INSERT INTO announcements (text) VALUES (?)', (text,))
    log('Announcement posted: ' + text)
    db().commit()
    return get_anns()


@app.delete('/api/announcements/<int:aid>')
@auth('admin')
def del_ann(aid):
    row = db().execute('SELECT text FROM announcements WHERE id=?', (aid,)).fetchone()
    if not row:
        return jsonify(success=False, message='Announcement not found'), 404
    db().execute('DELETE FROM announcements WHERE id=?', (aid,))
    log('Announcement deleted: ' + row['text'])
    db().commit()
    return get_anns()


STUDENT_FIELDS = {'name': 100, 'program': 40, 'year_level': 40, 'guardian': 120, 'contact': 20}
PHONE = re.compile(r'^[0-9+()\-\s]{7,20}$')


def next_student_id():
    last = db().execute("SELECT MAX(CAST(SUBSTR(student_id, 6) AS INTEGER)) FROM students").fetchone()[0] or 0
    return f'2026-{last + 1:04d}'


def student_fields(d, require):
    out = {}
    for k, limit in STUDENT_FIELDS.items():
        if k in d:
            v = str(d.get(k) or '').strip()
            if len(v) > limit:
                raise ValueError(f"{k.replace('_', ' ')} is too long (max {limit} characters)")
            out[k] = v
    if (require and not (out.get('name') and out.get('program'))) or \
            any(k in out and not out[k] for k in ('name', 'program')):
        raise ValueError('Name and program are required')
    if out.get('contact') and not PHONE.match(out['contact']):
        raise ValueError('Contact number can only use digits, spaces, +, - and parentheses')
    return out


@app.get('/api/students')
@auth('admin', 'teacher')
def get_students():
    rows = db().execute('SELECT student_id AS id, name, program, year_level, guardian, contact, status '
                        'FROM students ORDER BY student_id').fetchall()
    return jsonify(students=[dict(r) for r in rows])


@app.post('/api/students')
@auth('admin', 'teacher')
def add_student():
    try:
        f = student_fields(body(), True)
    except ValueError as e:
        return jsonify(success=False, message=str(e)), 400
    s = {'id': next_student_id(), 'name': f['name'], 'program': f['program'], 'year_level': f.get('year_level', ''),
         'guardian': f.get('guardian', ''), 'contact': f.get('contact', ''), 'status': 'Enrolled'}
    db().execute('INSERT INTO students (student_id, name, program, year_level, guardian, contact, status) '
                 'VALUES (?,?,?,?,?,?,?)',
                 (s['id'], s['name'], s['program'], s['year_level'], s['guardian'], s['contact'], s['status']))
    log(f"Student added: {s['name']} ({s['id']})")
    db().commit()
    return jsonify(success=True, student=s)


@app.patch('/api/students/<sid>')
@auth('admin', 'teacher')
def update_student(sid):
    d = body()
    try:
        f = student_fields(d, False)
    except ValueError as e:
        return jsonify(success=False, message=str(e)), 400
    details = bool(f)
    if 'status' in d:
        if d['status'] not in STATUS:
            return jsonify(success=False, message='Invalid status'), 400
        f['status'] = d['status']
    if not f:
        return jsonify(success=False, message='Nothing to update'), 400
    sets = ', '.join(f'{k}=?' for k in f)  # column names come from the fixed whitelist above
    cur = db().execute(f'UPDATE students SET {sets} WHERE student_id=?', (*f.values(), sid))
    if cur.rowcount == 0:
        return jsonify(success=False, message='Student not found'), 404
    if details:
        log('Student updated: ' + sid)
    if 'status' in d:
        log(f"Student {sid} status set to {d['status']}")
    db().commit()
    return jsonify(success=True)


@app.delete('/api/students/<sid>')
@auth('admin', 'teacher')
def del_student(sid):
    db().execute('DELETE FROM students WHERE student_id=?', (sid,))
    log('Student removed: ' + sid)
    db().commit()
    return jsonify(success=True)


@app.get('/api/users')
@auth('admin')
def get_users():
    rows = db().execute('SELECT username, role, name, details FROM users ORDER BY id').fetchall()
    return jsonify(users=[{**dict(r), 'details': json.loads(r['details'] or '{}')} for r in rows])


ROLES = ('admin', 'teacher', 'staff', 'student')
USERNAME = re.compile(r'^[a-z0-9._-]{3,30}$')
EXTRA = {'admin': [], 'student': ['program'], 'teacher': ['dept'], 'staff': ['post', 'spot']}  # details asked per role


def remove_account(username):
    """Delete a login account, its saved schedule/vault, and end its sessions."""
    for table in ('users', 'schedules', 'encrypted_vault'):
        db().execute(f'DELETE FROM {table} WHERE username=?', (username,))
    db().execute('INSERT OR IGNORE INTO removed_accounts (username) VALUES (?)', (username,))
    for t in [t for t, u in SESSIONS.items() if u['username'] == username]:
        SESSIONS.pop(t)


@app.post('/api/users')
@auth('admin')
def add_user():
    d = body()
    role = d.get('role')
    username = (d.get('username') or '').strip().lower()
    name = (d.get('name') or '').strip()
    pw = d.get('password') or ''
    if role not in ROLES:
        return jsonify(success=False, message='Choose a role.'), 400
    if not name or len(name) > 100:
        return jsonify(success=False, message='Enter a name (max 100 characters).'), 400
    if not USERNAME.match(username):
        return jsonify(success=False, message='Username: 3-30 letters, numbers, dot, dash or underscore.'), 400
    if not 8 <= len(pw) <= 64:
        return jsonify(success=False, message='Password must be 8 to 64 characters.'), 400
    details = {}
    for k in EXTRA[role]:
        v = str(d.get(k) or '').strip()
        if not v or len(v) > 40:
            return jsonify(success=False, message=f'Enter the {k} (max 40 characters).'), 400
        details[k] = v
    if db().execute('SELECT 1 FROM users WHERE username=?', (username,)).fetchone():
        return jsonify(success=False, message='That username is already taken.'), 409
    if role == 'student':  # a student account also gets a student record
        details['id'] = next_student_id()
        db().execute('INSERT INTO students (student_id, name, program, status) VALUES (?,?,?,?)',
                     (details['id'], name, details['program'], 'Enrolled'))
    db().execute('INSERT INTO users (username, password, role, name, details) VALUES (?,?,?,?,?)',
                 (username, generate_password_hash(pw, method=HASH), role, name, json.dumps(details)))
    log(f'Account created: {username} ({role})')
    db().commit()
    return jsonify(success=True, user={'username': username, 'role': role, 'name': name, 'details': details})


@app.delete('/api/users/<username>')
@auth('admin')
def del_user(username):
    username = username.strip().lower()
    row = db().execute('SELECT role FROM users WHERE username=?', (username,)).fetchone()
    if not row:
        return jsonify(success=False, message='Account not found.'), 404
    if username == g.user['username']:
        return jsonify(success=False, message='To remove your own account, use Delete my account on your Profile page.'), 400
    if row['role'] == 'admin':
        return jsonify(success=False, message='Admin accounts cannot be deleted by another admin.'), 403
    remove_account(username)
    log(f"Account deleted: {username} ({row['role']})")
    db().commit()
    return jsonify(success=True)


@app.delete('/api/account')
@auth('admin')
def delete_my_account():
    me = g.user['username']
    row = db().execute('SELECT password FROM users WHERE username=?', (me,)).fetchone()
    if not row or not check_password_hash(row['password'], body().get('password') or ''):
        return jsonify(success=False, message='Wrong password.'), 403  # not 401, so the page does not log out
    if db().execute("SELECT COUNT(*) FROM users WHERE role='admin'").fetchone()[0] <= 1:
        return jsonify(success=False, message='You are the last admin. Create another admin first.'), 400
    log('Admin deleted their own account')
    remove_account(me)
    db().commit()
    return jsonify(success=True)


@app.get('/api/stats')
@auth('admin')
def stats():
    one = lambda q: db().execute(q).fetchone()[0]
    return jsonify(users=one('SELECT COUNT(*) FROM users'),
                   events=one("SELECT COUNT(*) FROM events WHERE ts >= date('now','localtime')"),
                   routes=one('SELECT COUNT(*) FROM routes'),
                   announcements=one('SELECT COUNT(*) FROM announcements'))


@app.get('/api/activity')
@auth('admin')
def activity():
    limit = min(int(request.args.get('limit', 50)), 500)
    rows = db().execute('SELECT msg, actor, role, at FROM activity ORDER BY id DESC LIMIT ?', (limit,)).fetchall()
    return jsonify(activity=[dict(r) for r in rows])


@app.post('/api/routes')
@auth()
def log_route():
    d = body()
    db().execute('INSERT INTO routes (username, src, dst, algo, meters) VALUES (?,?,?,?,?)',
                 (g.user['username'], d.get('src'), d.get('dst'), d.get('algo'), d.get('meters')))
    log(f"Route searched: {str(d.get('src'))[:60]} to {str(d.get('dst'))[:60]} ({str(d.get('algo'))[:20]})")
    db().commit()
    return jsonify(success=True)


@app.get('/api/schedule')
@auth()
def get_schedule():
    row = db().execute('SELECT data FROM schedules WHERE username=?', (g.user['username'],)).fetchone()
    return jsonify(rows=json.loads(row['data']) if row else [])


@app.put('/api/schedule')
@auth()
def put_schedule():
    db().execute('INSERT OR REPLACE INTO schedules VALUES (?,?)',
                 (g.user['username'], json.dumps(body().get('rows', []))))
    log('Schedule saved')
    db().commit()
    return jsonify(success=True)


# Encrypted schedule image
@app.post('/api/vault/save')
@auth()
def save_vault():
    d = body()
    c, salt, iv = d.get('c'), d.get('salt'), d.get('iv')
    if not (c and salt and iv):
        return jsonify(success=False, message='Missing data'), 400
    u = g.user['username']
    db().execute('DELETE FROM encrypted_vault WHERE username=?', (u,))
    db().execute('INSERT INTO encrypted_vault (username, ciphertext, salt, iv) VALUES (?,?,?,?)', (u, c, salt, iv))
    log('Encrypted schedule image saved')
    db().commit()
    return jsonify(success=True, message='Encrypted data stored safely on server.')


@app.get('/api/vault/load')
@auth()
def load_vault():
    row = db().execute('SELECT ciphertext, salt, iv FROM encrypted_vault WHERE username=? ORDER BY id DESC',
                       (g.user['username'],)).fetchone()
    return jsonify(success=True, vault={'c': row['ciphertext'], 'salt': row['salt'], 'iv': row['iv']} if row else None)


@app.delete('/api/vault')
@auth()
def delete_vault():
    db().execute('DELETE FROM encrypted_vault WHERE username=?', (g.user['username'],))
    log('Encrypted schedule image deleted')
    db().commit()
    return jsonify(success=True)


# BCIHS map from OpenStreetMap 
OSM_WAY = 351870185
OVERPASS = 'https://overpass-api.de/api/interpreter'
CAMPUS_FILE = os.path.join(BASE, 'campus.json')  
WALK = {'footway', 'path', 'pedestrian', 'service', 'steps', 'living_street', 'residential',
        'track', 'unclassified', 'corridor', 'tertiary', 'secondary', 'primary',
        'cycleway', 'bridleway', 'platform', 'crossing'}
FOOT_OK = ('yes', 'designated', 'permissive')  # any highway explicitly open to pedestrians counts as walkable


def haversine(a, b):
    """Great-circle distance in metres between two (lat, lng) pairs."""
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 2 * 6371008.8 * math.asin(min(1.0, math.sqrt(h)))


def to_latlng(campus):
    """Upgrade an old campus.json (metre offsets from an origin) to [lat, lng] with 10 decimals."""
    if campus.get('format') == 'latlng' or 'origin' not in campus:
        return campus
    olat, olng = campus['origin']['lat'], campus['origin']['lng']
    kx = 111320 * math.cos(math.radians(olat))
    campus['nodes'] = {k: [round(olat - y / 110540, 10), round(olng + x / kx, 10)] for k, (x, y) in campus['nodes'].items()}
    campus.pop('origin', None)
    campus['format'] = 'latlng'
    return campus


def build_campus():
    q = (f'[out:json][timeout:60];way({OSM_WAY})->.s;.s map_to_area->.a;'
         '(.s;way(area.a)[highway];way(area.a)[building];node(area.a)[entrance];'
         'node(area.a)[barrier=gate];node(area.a)[amenity];);out body;>;out skel qt;')
    req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({'data': q}).encode(),
                                 headers={'User-Agent': 'NAVILINK/1.0'})
    with urllib.request.urlopen(req, timeout=70) as r:
        els = json.load(r)['elements']
    nodes = {}
    for e in els:  
        if e['type'] == 'node' and not (e['id'] in nodes and 'tags' in nodes[e['id']]):
            nodes[e['id']] = e
    ways = [e for e in els if e['type'] == 'way']
    school = next((w for w in ways if w['id'] == OSM_WAY), None)
    if not school:
        raise ValueError('school outline not found')
    sp = [nodes[i] for i in school['nodes'] if i in nodes]
    m = 0.0004  
    lat0, lat1 = min(n['lat'] for n in sp) - m, max(n['lat'] for n in sp) + m
    lon0, lon1 = min(n['lon'] for n in sp) - m, max(n['lon'] for n in sp) + m
    inside = lambda n: lat0 <= n['lat'] <= lat1 and lon0 <= n['lon'] <= lon1
    proj = lambda n: (n['lat'], n['lon'])  # everything stays latitude/longitude (decimal degrees)

    verts, edges = {}, set()
    for w in ways:
        t = w.get('tags', {})
        if (t.get('highway') in WALK or (t.get('highway') and t.get('foot') in FOOT_OK)) and t.get('foot') != 'no':
            ids = [i for i in w['nodes'] if i in nodes]
            for a, b in zip(ids, ids[1:]):
                if inside(nodes[a]) and inside(nodes[b]):
                    verts[str(a)], verts[str(b)] = proj(nodes[a]), proj(nodes[b])
                    edges.add((str(a), str(b)))

    raw = []  # (kind, name, x, y)
    for w in ways:
        t = w.get('tags', {})
        if 'building' in t and w['id'] != OSM_WAY:
            pts = [proj(nodes[i]) for i in w['nodes'] if i in nodes]
            if pts:
                raw.append(('building', t.get('name') or t.get('ref') or '',
                            sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)))  # (lat, lng)
    for n in nodes.values():
        t = n.get('tags', {})
        if inside(n) and (t.get('entrance') or t.get('barrier') == 'gate'):
            raw.append(('gate', t.get('name', ''), *proj(n)))
        elif inside(n) and t.get('amenity') and t.get('name'):
            raw.append(('poi', t['name'], *proj(n)))
    raw.sort(key=lambda r: (r[0] != 'gate', r[1] == ''))
    counts, places = {}, []
    for kind, name, x, y in raw[:60]:  # x = latitude, y = longitude
        if not name:
            counts[kind] = counts.get(kind, 0) + 1
            name = ('Gate ' if kind == 'gate' else 'Building ') + str(counts[kind])
        places.append((name, x, y))
    if not places and not verts:
        raise ValueError('no paths or buildings are mapped for this school')

    estimated = len(edges) == 0
    out_places = []
    if estimated:  # no mapped walkways: link each place to its 3 nearest neighbours
        for i, (name, x, y) in enumerate(places):
            verts[f'p{i}'] = (x, y)
            out_places.append({'name': name, 'node': f'p{i}'})
        for i, (_, x, y) in enumerate(places):
            near = sorted((j for j in range(len(places)) if j != i),
                          key=lambda j: haversine((places[j][1], places[j][2]), (x, y)))[:3]
            edges.update((f'p{min(i, j)}', f'p{max(i, j)}') for j in near)
    else:
        for name, x, y in places:
            node = min(verts, key=lambda k: haversine(verts[k], (x, y)))
            out_places.append({'name': name, 'node': node})
    return {'format': 'latlng', 'estimated': estimated,
            'nodes': {k: [round(v[0], 10), round(v[1], 10)] for k, v in verts.items()},
            'edges': [list(e) for e in sorted(edges)], 'places': out_places}


def merge_walkways(campus, old):
    """Keep the walkways an admin drew by hand when the map is rebuilt from OpenStreetMap."""
    walks = (old or {}).get('walkways') or []
    for w in walks:
        campus['nodes'].update(w.get('nodes', {}))
        have = {tuple(sorted(e)) for e in campus['edges']}
        for a, b in w.get('edges', []):
            if a in campus['nodes'] and b in campus['nodes'] and tuple(sorted((a, b))) not in have:
                campus['edges'].append([a, b])
                have.add(tuple(sorted((a, b))))
    if walks:
        campus['walkways'] = walks
    return campus


@app.post('/api/campus')
@auth('admin')
def save_campus():
    """Admin saved a map with hand-drawn walkways."""
    c = body().get('campus')
    ok = isinstance(c, dict) and isinstance(c.get('nodes'), dict) and c['nodes'] and isinstance(c.get('edges'), list)
    if ok:
        ok = all(isinstance(v, list) and len(v) == 2 and all(isinstance(x, (int, float)) for x in v) for v in c['nodes'].values())
    if ok:
        ok = all(isinstance(e, list) and len(e) == 2 and e[0] in c['nodes'] and e[1] in c['nodes'] for e in c['edges'])
    if not ok:
        return jsonify(success=False, message='That campus map is not valid.'), 400
    keep = {k: c[k] for k in ('format', 'estimated', 'nodes', 'edges', 'places', 'walkways') if k in c}
    keep['format'] = 'latlng'
    with open(CAMPUS_FILE, 'w', encoding='utf-8') as f:
        json.dump(keep, f)
    log('Campus walkways updated')
    db().commit()
    return jsonify(success=True)


@app.get('/api/campus')
@auth()
def get_campus():
    refresh = request.args.get('refresh') == '1' and g.user['role'] == 'admin'
    if not refresh and os.path.exists(CAMPUS_FILE):
        with open(CAMPUS_FILE, encoding='utf-8') as f:
            return jsonify(campus=to_latlng(json.load(f)))
    try:
        campus = build_campus()
        if os.path.exists(CAMPUS_FILE):
            with open(CAMPUS_FILE, encoding='utf-8') as f:
                campus = merge_walkways(campus, json.load(f))

    except Exception as e:
        # Fallback pag nahulog if offline
        fallback = to_latlng({
            'origin': {'lat': 13.7553417, 'lng': 121.0545275},
            'estimated': True,
            'nodes': {
                'gate': [0.0, 42.0],
                'admin_bldg': [-18.0, 12.0],
                'main_bldg': [15.0, -5.0],
                'quadrangle': [0.0, -18.0],
                'library': [-28.0, -25.0],
                'canteen': [30.0, 18.0],
                'gym': [25.0, -35.0]
            },
            'edges': [
                ['gate', 'admin_bldg'], ['gate', 'canteen'], ['gate', 'main_bldg'],
                ['admin_bldg', 'quadrangle'], ['admin_bldg', 'library'],
                ['main_bldg', 'quadrangle'], ['main_bldg', 'canteen'],
                ['quadrangle', 'library'], ['quadrangle', 'gym'], ['main_bldg', 'gym']
            ],
            'places': [
                {'name': 'Main Gate', 'node': 'gate'},
                {'name': 'Admin Building', 'node': 'admin_bldg'},
                {'name': 'Main Academic Building', 'node': 'main_bldg'},
                {'name': 'Campus Quadrangle', 'node': 'quadrangle'},
                {'name': 'School Library', 'node': 'library'},
                {'name': 'School Canteen', 'node': 'canteen'},
                {'name': 'Covered Court / Gymnasium', 'node': 'gym'}
            ]
        })
        return jsonify(campus=fallback)

    with open(CAMPUS_FILE, 'w', encoding='utf-8') as f:
        json.dump(campus, f)
    log('Campus map refreshed')
    db().commit()
    return jsonify(campus=campus)


init_db() 


if __name__ == '__main__':
    print('Starting NAVILINK server on http://127.0.0.1:5000')
    app.run(debug=os.environ.get('FLASK_DEBUG') == '1', port=5000)
