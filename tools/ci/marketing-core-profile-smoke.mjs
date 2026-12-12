import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = 'http://localhost:3000';
const expectedProfile = 'MARKETING_CORE';
async function request(path, options = {}) {
  return fetch(new URL(path, base), {
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
    ...options,
  });
}

function json(method, body, extraHeaders = {}) {
  return {
    method,
    headers: { 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body),
  };
}

const credentials = {
  provider: 'LOCAL',
  name: 'Marketing Core CI',
  email: 'profile-smoke@example.test',
  password: randomUUID(),
  company: 'Marketing Core Smoke',
  preferredLanguage: 'vi',
};
const register = await request('/auth/register', json('POST', credentials));
assert.equal(register.status, 200, 'The first workspace should register on the isolated empty database');
const cookies = new Map(register.headers.getSetCookie().map((header) => {
  const pair = header.split(';', 1)[0];
  const delimiter = pair.indexOf('=');
  return [pair.slice(0, delimiter), pair.slice(delimiter + 1)];
}));
assert.ok(cookies.get('auth'), 'Registration must establish an authenticated session');
const csrf = cookies.get('csrf_token');
assert.ok(csrf, 'Registration must issue a CSRF token');
const cookie = [...cookies].map(([key, value]) => key + '=' + value).join('; ');
const session = { cookie, 'x-csrf-token': csrf };
const self = await request('/user/self', { headers: session });
assert.equal(self.status, 200, 'The new workspace owner must authenticate');
assert.equal((await self.json()).productProfile, expectedProfile);
const registrationPolicy = await request('/auth/can-register');
assert.equal((await registrationPolicy.json()).register, false, 'Public registration must close after bootstrap');

const denied = [
  ['POST', '/media/designs', 'designer_edit', {}],
  ['POST', '/media/designs/render', 'designer_edit', {}],
  ['POST', '/media/designs/render-video', 'designer_edit', {}],
  ['POST', '/media/designs/bulk-create', 'designer_bulk_create', {}],
  ['POST', '/media/designs/fixture/export', 'designer_edit', {}],
  ['POST', '/media/generate-video', 'media_audio_video', {}],
  ['POST', '/media/generate-image', 'legacy_image_generation', { prompt: '' }],
  ['POST', '/media/generate-music', 'media_audio_video', {}],
  ['POST', '/media/image-to-image', 'media_transform', {}],
  ['POST', '/media/heygen/video', 'media_audio_video', {}],
  ['POST', '/media/deepgram/transcribe', 'media_audio_video', {}],
  ['POST', '/media/studio/openrouter/generate', 'provider_studio_generate', {
    operation: 'image',
    input: { prompt: '' },
  }],
  ['POST', '/files/information', 'media_transform', {}],
  ['POST', '/files/import', 'ai_designer', {
    name: 'unused',
    url: 'https://example.invalid/fixture.png',
    aiDesigner: 'reference',
  }],
  ['GET', '/media/stock/photos?query=', 'stock_marketplace'],
  ['GET', '/template-store/status', 'template_marketplace'],
  ['GET', '/public/design-share/fixture', 'designer_public_share'],
  ['POST', '/copilot/chat', 'standalone_agent', {}],
];
for (const [method, path, capability, body] of denied) {
  const options = method === 'GET' ? { headers: session } : json(method, body, session);
  const response = await request(path, options);
  assert.equal(response.status, 403, method + ' ' + path);
  const error = await response.json();
  assert.equal(error.code, 'PRODUCT_CAPABILITY_DISABLED', method + ' ' + path);
  assert.equal(error.capability, capability, method + ' ' + path);
}

const files = await request('/files', { headers: session });
assert.equal(files.status, 200, 'Authorized native Files listing remains accessible');
console.log('Authenticated Marketing Core profile smoke passed ' + denied.length + ' negative routes and retained Files listing.');
