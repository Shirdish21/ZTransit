import axios, { AxiosRequestConfig } from 'axios';

export class UpstreamApiError extends Error {
  statusCode: number;
  provider: string;
  details?: unknown;

  constructor(message: string, statusCode = 502, provider = 'upstream', details?: unknown) {
    super(message);
    this.name = 'UpstreamApiError';
    this.statusCode = statusCode;
    this.provider = provider;
    this.details = details;
  }
}

export async function fetchJson<T>(
  url: string,
  options: AxiosRequestConfig = {},
  provider = 'upstream'
): Promise<T> {
  try {
    const response = await axios.get<T>(url, {
      timeout: options.timeout ?? 15000,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ZTransit-PublicTransportAssistant/1.0',
        ...(options.headers ?? {}),
      },
      params: options.params,
      validateStatus: (status) => status >= 200 && status < 500,
    });

    if (response.status >= 400) {
      const errBody = response.data as { error?: string } | undefined;
      throw new UpstreamApiError(
        errBody?.error || `${provider} returned HTTP ${response.status}`,
        response.status === 429 ? 429 : response.status === 400 ? 400 : 502,
        provider,
        response.data
      );
    }

    return response.data;
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      throw err;
    }
    if (axios.isAxiosError(err)) {
      const isTimeout = err.code === 'ECONNABORTED' || err.message.includes('timeout');
      throw new UpstreamApiError(
        isTimeout
          ? `${provider} request timed out`
          : `Unable to reach ${provider}: ${err.message}`,
        isTimeout ? 504 : 503,
        provider
      );
    }
    throw new UpstreamApiError(`Unexpected error contacting ${provider}`, 503, provider);
  }
}

export async function fetchBuffer(
  url: string,
  timeout = 15000,
  provider = 'upstream'
): Promise<Uint8Array> {
  try {
    const response = await axios.get<ArrayBuffer>(url, {
      timeout,
      responseType: 'arraybuffer',
      headers: {
        'User-Agent': 'ZTransit-PublicTransportAssistant/1.0',
      },
      validateStatus: (status) => status >= 200 && status < 500,
    });

    if (response.status >= 400) {
      throw new UpstreamApiError(`${provider} returned HTTP ${response.status}`, 502, provider);
    }

    return new Uint8Array(response.data);
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      throw err;
    }
    if (axios.isAxiosError(err)) {
      const isTimeout = err.code === 'ECONNABORTED' || err.message.includes('timeout');
      throw new UpstreamApiError(
        isTimeout
          ? `${provider} feed timed out`
          : `Unable to reach ${provider}: ${err.message}`,
        isTimeout ? 504 : 503,
        provider
      );
    }
    throw new UpstreamApiError(`Unexpected error fetching binary feed from ${provider}`, 503, provider);
  }
}
