import { parseArgs } from 'node:util';
import { buildRunConfig } from '../../config/load.js';
import { loadContract } from '../../figma/contract.js';
import { captureOnePage, createRuntime } from '../../runtime.js';
import { emit } from '../output.js';

export async function captureOne(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      figma: { type: 'string' },
      'capture-id': { type: 'string' },
      viewport: { type: 'string', default: 'desktop' },
      authorized: { type: 'boolean', default: false },
      headed: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (!values.url || !values.figma || !values['capture-id'])
    throw new Error('usage: lmcap capture-one --url U --figma F --capture-id ID --authorized');
  const config = buildRunConfig({
    url: values.url,
    figma: values.figma,
    authorized: values.authorized,
    viewports: values.viewport,
    headed: values.headed,
  });
  const rt = createRuntime(config, loadContract());
  try {
    emit(await captureOnePage(rt, values.url, config.viewports[0]!, values['capture-id']));
  } finally {
    await rt.close();
  }
}
