import { config } from '@app/common/config';
import { createGateway } from './gateway';

async function main() {
  const app = await createGateway();
  await app.listen(8000, config.HOST);
}

void main();
