import test from 'node:test';
import assert from 'node:assert/strict';
test('Google Drive read-only access', async () => {
  const token = process.env.DRIVE_ACCESS_TOKEN;
  assert.ok(token, 'Set DRIVE_ACCESS_TOKEN for this integration');
  const response = await fetch('https://www.googleapis.com/drive/v3/about?fields=kind', {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).kind, 'drive#about');
});
