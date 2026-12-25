/** Calls the management API of RabbitMQ */
export async function rabbitmq<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(`http://localhost:15672/api/${path}`, {
    method,
    headers: {
      authorization: `Basic ${btoa('nest:nest')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
