// tests/db-integration/p70-site-content.test.mjs — migration 20260127: every page is seeded with one published
// version; visitors and signed-in users read published rows only (and only the public columns); nobody but the
// server writes; one draft and one published version per page, even with publishes racing; restore makes a NEW
// published version and keeps history.
import assert from 'node:assert/strict'
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
let passed = 0
async function test(name, fn) { try { await fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}`); throw e } }

async function main() {
  const pg = await import('pg')
  const Client = (pg.default || pg).Client
  const c = new Client({ connectionString: DATABASE_URL }); await c.connect()
  const q = async (s, p) => (await c.query(s, p)).rows
  const one = async (s, p) => (await q(s, p))[0]
  console.log('P70 — WEBSITE CONTENT (20260127)')
  // Work on the tour page and put it back exactly as it was.
  const before = await q(`SELECT * FROM public.site_content_versions WHERE page_key = 'tour' ORDER BY version_number`)
  const asRole = async (role, sql, params) => { await c.query('BEGIN'); try { await c.query(`SET LOCAL ROLE ${role}`); return (await c.query(sql, params)).rows } finally { await c.query('ROLLBACK') } }
  try {
    await test('every page has exactly one published version, seeded with the approved copy', async () => {
      const rows = await q(`SELECT page_key, count(*) FILTER (WHERE status = 'published')::int AS n FROM public.site_content_versions GROUP BY 1 ORDER BY 1`)
      assert.deepEqual(rows.map((r) => [r.page_key, r.n]), [['global', 1], ['home', 1], ['inventory', 1], ['pricing', 1], ['tour', 1]])
      const home = await one(`SELECT content FROM public.site_content_versions WHERE page_key = 'home' AND version_number = 1`)
      assert.equal(home.content.sections.hero.highlight, 'Actually Uses.')
    })

    const draft = (await one(`SELECT public.site_content_save_draft('tour', $1::jsonb, 'p70 draft', NULL) AS id`, [JSON.stringify({ p70: 1 })])).id

    await test('anon and authenticated read published rows only, and only the public columns', async () => {
      for (const role of ['anon', 'authenticated']) {
        const rows = await asRole(role, `SELECT page_key, status FROM public.site_content_versions`)
        assert.ok(rows.length >= 5, role); assert.ok(rows.every((r) => r.status === 'published'), `${role} sees only published`)
        await assert.rejects(asRole(role, `SELECT created_by FROM public.site_content_versions`), /permission denied/, `${role} cannot read who wrote it`)
      }
    })

    await test('nobody but the server writes: no insert, update, delete or function call for anon/authenticated', async () => {
      for (const role of ['anon', 'authenticated']) {
        await assert.rejects(asRole(role, `INSERT INTO public.site_content_versions (page_key, version_number, status, content, published_at) VALUES ('tour', 999, 'published', '{}', now())`), /permission denied/)
        await assert.rejects(asRole(role, `UPDATE public.site_content_versions SET content = '{}' WHERE page_key = 'tour'`), /permission denied/)
        await assert.rejects(asRole(role, `DELETE FROM public.site_content_versions WHERE page_key = 'tour'`), /permission denied/)
        await assert.rejects(asRole(role, `SELECT public.site_content_publish('tour', NULL, NULL)`), /permission denied/)
        await assert.rejects(asRole(role, `SELECT public.site_content_save_draft('tour', '{}'::jsonb, '', NULL)`), /permission denied/)
        await assert.rejects(asRole(role, `SELECT public.site_content_rollback('tour', 1, NULL, '')`), /permission denied/)
      }
    })

    await test('one draft per page: saving again updates it in place', async () => {
      const again = (await one(`SELECT public.site_content_save_draft('tour', $1::jsonb, 'p70 draft 2', NULL) AS id`, [JSON.stringify({ p70: 2 })])).id
      assert.equal(again, draft)
      const d = await q(`SELECT content FROM public.site_content_versions WHERE page_key = 'tour' AND status = 'draft'`)
      assert.equal(d.length, 1); assert.deepEqual(d[0].content, { p70: 2 })
      await assert.rejects(c.query(`INSERT INTO public.site_content_versions (page_key, version_number, status, content) VALUES ('tour', 998, 'draft', '{}')`), /site_content_one_draft/)
    })

    await test('publishing a stale draft id is refused; publishing makes the draft live and supersedes the old one', async () => {
      await assert.rejects(c.query(`SELECT public.site_content_publish('tour', NULL, gen_random_uuid())`), /draft changed/)
      await c.query(`SELECT public.site_content_publish('tour', NULL, $1)`, [draft])
      const rows = await q(`SELECT version_number, status FROM public.site_content_versions WHERE page_key = 'tour' ORDER BY 1`)
      assert.deepEqual(rows.filter((r) => r.status === 'published').map((r) => r.version_number), [rows.at(-1).version_number])
      assert.equal(rows.filter((r) => r.status === 'draft').length, 0)
      await assert.rejects(c.query(`SELECT public.site_content_publish('tour', NULL, NULL)`), /no draft to publish/)
    })

    await test('publishes racing from two connections still leave exactly one published version', async () => {
      const a = new Client({ connectionString: DATABASE_URL }), b = new Client({ connectionString: DATABASE_URL })
      await a.connect(); await b.connect()
      try {
        await c.query(`SELECT public.site_content_save_draft('tour', '{"p70":3}'::jsonb, 'race', NULL)`)
        const results = await Promise.allSettled([a, b].map((x) => x.query(`SELECT public.site_content_publish('tour', NULL, NULL)`)))
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'one wins, the other finds no draft')
        assert.equal((await one(`SELECT count(*)::int n FROM public.site_content_versions WHERE page_key = 'tour' AND status = 'published'`)).n, 1)
      } finally { await a.end(); await b.end() }
    })

    await test('restore makes a NEW published version from an old one; history is kept', async () => {
      const max = (await one(`SELECT max(version_number) AS m FROM public.site_content_versions WHERE page_key = 'tour'`)).m
      await c.query(`SELECT public.site_content_rollback('tour', 1, NULL, '')`)
      const live = await one(`SELECT version_number, content, restored_from, change_note FROM public.site_content_versions WHERE page_key = 'tour' AND status = 'published'`)
      assert.equal(live.version_number, max + 1); assert.equal(live.restored_from, 1); assert.equal(live.change_note, 'Restored version 1')
      assert.deepEqual(live.content, before.find((r) => r.version_number === 1).content)
      assert.ok((await one(`SELECT count(*)::int n FROM public.site_content_versions WHERE page_key = 'tour'`)).n >= 4, 'earlier versions are kept')
      await assert.rejects(c.query(`SELECT public.site_content_rollback('tour', 9999, NULL, '')`), /no such version/)
    })

    await test('row-level security is on and the table only accepts known pages and statuses', async () => {
      assert.equal((await one(`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.site_content_versions'::regclass`)).relrowsecurity, true)
      await assert.rejects(c.query(`SELECT public.site_content_save_draft('admin', '{}'::jsonb, '', NULL)`), /check/)
    })
  } finally {
    await c.query(`DELETE FROM public.site_content_versions WHERE page_key = 'tour'`)
    for (const r of before) {
      await c.query(`INSERT INTO public.site_content_versions (id, page_key, version_number, status, content, change_note, restored_from, created_by, created_at, updated_at, published_by, published_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [r.id, r.page_key, r.version_number, r.status, r.content, r.change_note, r.restored_from, r.created_by, r.created_at, r.updated_at, r.published_by, r.published_at])
    }
    await c.end()
  }
  console.log(`P70: ${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
