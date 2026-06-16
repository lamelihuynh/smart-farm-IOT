const AIO_USERNAME = 'xamnhach';
const AIO_KEY = process.env.ADAFRUIT_IO_KEY;
const BASE = `https://io.adafruit.com/api/v2/${AIO_USERNAME}`;

export interface FeedLastData {
  value: string;
  created_at?: string;
}

async function aioFetch(path: string, options?: RequestInit) {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'X-AIO-Key': AIO_KEY,
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Adafruit lỗi [${response.status}]: ${body}`);
  }

  return response.json();
}

export async function getFeedLastData(feedKey: string): Promise<FeedLastData> {
  const data = await aioFetch(`/feeds/${feedKey}/data/last`);
  return {
    value: data.value ?? '0',
    created_at: data.created_at,
  };
}

export async function getFeedValue(feedKey: string): Promise<string> {
  const data = await getFeedLastData(feedKey);
  return data.value;
}

export async function setFeedValue(feedKey: string, value: string) {
  return aioFetch(`/feeds/${feedKey}/data`, {
    method: 'POST',
    body: JSON.stringify({ value }),
  });
}
