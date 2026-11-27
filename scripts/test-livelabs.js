import 'dotenv/config';
import { closeLiveLabsPool } from '../livelabs/database.js';
import { runLiveLabsCommand } from '../livelabs/command.js';

const query = process.argv.slice(2).join(' ').trim();
if (!query) {
  if (!process.env.NODE_TEST_CONTEXT) {
    console.error('Usage: npm run livelabs:test -- "what you want to learn"');
    process.exitCode = 1;
  }
} else {
  try {
    console.log(await runLiveLabsCommand(query));
  } catch (error) {
    console.error('LiveLabs test failed:', error.code || error.message || error.name);
    process.exitCode = 1;
  } finally {
    await closeLiveLabsPool();
  }
}
