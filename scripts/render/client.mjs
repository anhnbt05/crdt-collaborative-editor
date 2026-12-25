import { setTimeout as delay } from 'node:timers/promises';

const API = 'https://api.render.com/v1';
const transientStatuses = new Set([429, 500, 502, 503, 504]);

export class RenderClient {
  constructor(apiKey, { request = fetch, sleep = delay } = {}) {
    this.apiKey = apiKey;
    this.request = request;
    this.sleep = sleep;
  }

  getService(serviceId) {
    return this.send('GET', `/services/${serviceId}`);
  }

  deploy(serviceId, imageUrl) {
    return this.send('POST', `/services/${serviceId}/deploys`, {
      imageUrl,
      clearCache: 'do_not_clear',
    });
  }

  getDeploy(serviceId, deployId) {
    return this.send('GET', `/services/${serviceId}/deploys/${deployId}`);
  }

  setEnvironmentVariable(serviceId, key, value) {
    return this.send('PUT', `/services/${serviceId}/env-vars/${encodeURIComponent(key)}`, { value });
  }

  async send(method, path, body) {
    const attempts = method === 'GET' ? 3 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      let response;
      try {
        response = await this.request(API + path, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: 'application/json',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      } catch {
        if (attempt + 1 < attempts) {
          await this.sleep(1000);
          continue;
        }
        throw new Error(method === 'POST'
          ? 'Render deploy request could not be confirmed. Check Render before rerunning.'
          : 'Render API connection failed.');
      }
      if (response.ok) {
        try {
          return await response.json();
        } catch {
          throw new Error(method === 'POST'
            ? 'Render deploy response was invalid. Check Render before rerunning.'
            : 'Render returned an invalid JSON response.');
        }
      }
      await response.body?.cancel().catch(() => undefined);
      const retryAfter = response.headers.get('Retry-After');
      const seconds = retryAfter === null ? 1 : Number(retryAfter);
      if (transientStatuses.has(response.status) && attempt + 1 < attempts
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 30) {
        await this.sleep(seconds * 1000);
        continue;
      }
      throw new Error(`Render API ${method} failed (HTTP ${response.status}).`);
    }
  }
}
