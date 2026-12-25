import {
  ExtensionConfig,
} from '@extension-lib';
import { createMadaraExtension } from '@extension-lib';

const SITE_URL = 'https://aquamanga.io';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const config: ExtensionConfig = {
  id: 'aquamanga',
  kind: 'comic',
  name: 'Aqua Manga',
  version: '1.0.0',
  description: 'Aqua Manga extension - Read manhwa, manga & manhua online free',
  author: 'wzread',
  icon: './extension_icon.png',
  site: 'aquamanga.io',
};

const client = createMadaraExtension(config, SITE_URL, DEFAULT_UA);

export async function handleCall(method: string, params: any[]): Promise<any> {
  return client.call(method, params);
}

export { client, config };
export default client;

client.startBrowserHost();
