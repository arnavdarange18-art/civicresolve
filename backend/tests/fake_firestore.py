"""A tiny in-memory stand-in for the parts of google-cloud-firestore that FirestoreStore uses.

It is NOT the real service: it cannot check indexes, security rules, quotas or transaction contention.
It exists so the FirestoreStore code paths run in CI and the same API tests can be replayed against them.
"""
import copy


def _get(d, path):
    for p in path.split("."):
        d = d.get(p) if isinstance(d, dict) else None
    return d


class _Snap:
    def __init__(self, ref, data):
        self.reference, self._d, self.exists = ref, data, data is not None
        self.id = ref.id
        self.update_time = 1

    def get(self, field):
        return self._d[field]

    def to_dict(self):
        return copy.deepcopy(self._d) if self._d is not None else None


class _Doc:
    def __init__(self, col, id):
        self.col, self.id = col, id

    def set(self, data):
        self.col.rows[self.id] = copy.deepcopy(data)

    def get(self, transaction=None):
        return _Snap(self, self.col.rows.get(self.id))

    def update(self, patch):
        if self.id not in self.col.rows:
            raise KeyError("no document to update")
        self.col.rows[self.id].update(copy.deepcopy(patch))

    def delete(self):
        self.col.rows.pop(self.id, None)


class _Col:
    def __init__(self):
        self.rows, self.filters = {}, []

    def document(self, id):
        return _Doc(self, id)

    def where(self, field, op, val):
        q = _Query(self)
        return q.where(field, op, val)

    def stream(self):
        return _Query(self).stream()


class _Query:
    def __init__(self, col, filters=()):
        self.col, self.filters = col, list(filters)

    def where(self, field, op, val):
        return _Query(self.col, self.filters + [(field, op, val)])

    def stream(self):
        for id, d in list(self.col.rows.items()):
            ok = True
            for f, op, v in self.filters:
                x = _get(d, f)
                ok &= {"==": lambda: x == v, "in": lambda: x in v, "array_contains": lambda: v in (x or [])}[op]()
            if ok:
                yield _Snap(_Doc(self.col, id), d)


class _Tx:
    def set(self, ref, data):
        ref.set(data)


class _Batch:
    def __init__(self):
        self.writes = []

    def set(self, ref, data):
        self.writes.append(lambda: ref.set(data))

    def update(self, ref, patch, option=None):
        def apply():
            row = ref.get().to_dict()
            for path, value in patch.items():
                parent = row
                keys = path.split(".")
                for key in keys[:-1]:
                    parent = parent.setdefault(key, {})
                parent[keys[-1]] = value
            ref.set(row)
        self.writes.append(apply)

    def commit(self):
        for write in self.writes:
            write()


class FakeDb:
    def __init__(self):
        self.cols: dict[str, _Col] = {}

    def collection(self, name):
        return self.cols.setdefault(name, _Col())

    def transaction(self):
        return _Tx()

    def batch(self):
        return _Batch()

    def get_all(self, refs):
        return [ref.get() for ref in reversed(refs)]

    def write_option(self, **options):
        return options


class FakeFs:
    @staticmethod
    def transactional(fn):
        return fn


def fake_store():
    from app.store import FirestoreStore

    s = FirestoreStore.__new__(FirestoreStore)
    s.db, s._fs = FakeDb(), FakeFs()
    return s
