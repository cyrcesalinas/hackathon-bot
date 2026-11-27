import 'dotenv/config';
import { InstallGlobalCommands, RemoveGlobalCommands } from './utils.js';
import { OCI_TOPICS } from './agents/oci.js';
import { AI_DB_TOPICS } from './agents/ai-db.js';
import { MEMORY_COMMAND } from './memory-command.js';

// Ask an LLM a question using OpenRouter
const ASK_COMMAND = {
  name: 'ask',
  description: 'Ask for a clear, step-by-step explanation',
  options: [
    {
      type: 3,
      name: 'prompt',
      description: 'Your question or the concept you want to learn',
      required: true,
    },
  ],
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
};

const DB_COMMAND = {
  name: 'db',
  description: 'Ask questions about approved database data',
  type: 1,
  integration_types: [0],
  contexts: [0],
  options: [
    {
      type: 3,
      name: 'action',
      description: 'Choose a database action',
      required: true,
      choices: [
        { name: 'Discover schema tables and views for the approved catalog', value: 'scan' },
        { name: 'Check the bot connection to ADB', value: 'status' },
        { name: 'Query schema data; do not request or share sensitive information', value: 'lookup' },
      ],
    },
    {
      type: 3,
      name: 'question',
      description: 'Question for Query schema data only',
      required: false,
      max_length: 500,
    },
  ],
};

const RESEARCH_COMMAND = {
  name: 'research',
  description: 'Research a topic on the web and get cited sources',
  options: [
    {
      type: 3,
      name: 'query',
      description: 'The question or topic you want researched',
      required: true,
    },
  ],
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
};

// Command containing options

const STUDY_COMMAND = {
  name: 'study',
  description: 'Create study guides and take practice exams',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
  options: [
    {
      type: 3,
      name: 'action',
      description: 'Choose what to do with your study material',
      required: true,
      choices: [
        { name: 'Guide: Create a study guide', value: 'guide' },
        { name: 'Exam: Practice with a five-question quiz', value: 'exam' },
      ],
    },
    {
      type: 3,
      name: 'input',
      description: 'Topic or instructions for this activity (optional if you attach a file)',
      required: false,
      max_length: 1500,
    },
    {
      type: 11,
      name: 'file',
      description: 'Study file for Guide or Exam (PDF, TXT, Markdown, CSV, or JSON; max 8 MB)',
      required: false,
      file_types: ['.pdf', '.txt', '.md', '.markdown', '.csv', '.json'],
    },
  ],
};

const OCI_COMMAND = {
  name: 'oci',
  description: 'Learn about OCI infrastructure, AI, serverless, security, and operations',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
  options: [
    {
      type: 3,
      name: 'topic',
      description: 'Choose an Oracle service or architecture',
      required: true,
      choices: OCI_TOPICS.map(({ name, value }) => ({ name, value })),
    },
    {
      type: 3,
      name: 'question',
      description: 'A technical or conceptual question about the selected topic',
      required: true,
    },
  ],
};

const AI_DB_COMMAND = {
  name: 'ai-db',
  description: 'Learn about Oracle AI Database, vector search, Select AI, and AI Lakehouse',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
  options: [
    {
      type: 3,
      name: 'topic',
      description: 'Choose an Oracle database or AI architecture topic',
      required: true,
      choices: AI_DB_TOPICS.map(({ name, value }) => ({ name, value })),
    },
    {
      type: 3,
      name: 'question',
      description: 'A technical or conceptual question about the selected topic',
      required: true,
    },
  ],
};

const AGENT_COMMAND = {
  name: 'agent',
  description: 'Open the Agent Center to create, browse, manage, and run agents',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
};

const LIVELABS_COMMAND = {
  name: 'livelabs',
  description: 'Find Oracle LiveLabs workshops by meaning',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
  options: [
    {
      type: 3,
      name: 'query',
      description: 'Describe the Oracle product or skill you want to learn',
      required: true,
      max_length: 500,
    },
  ],
};

const ALL_COMMANDS = [
  ASK_COMMAND,
  DB_COMMAND,
  RESEARCH_COMMAND,
  STUDY_COMMAND,
  OCI_COMMAND,
  AI_DB_COMMAND,
  AGENT_COMMAND,
  LIVELABS_COMMAND,
  MEMORY_COMMAND,
];

try {
  const installedCommands = await InstallGlobalCommands(
    process.env.APP_ID,
    ALL_COMMANDS,
  );
  const removedCommands = await RemoveGlobalCommands(process.env.APP_ID, ['agents', 'challenge', 'test', 'dev']);
  const commandNames = installedCommands.map(({ name }) => `/${name}`).join(', ');
  console.log(`Installed ${installedCommands.length} global commands: ${commandNames}`);
  if (removedCommands.length) {
    console.log(`Removed legacy global commands: ${removedCommands.map((name) => `/${name}`).join(', ')}`);
  }
} catch (err) {
  console.error('Failed to install global commands:', err);
  process.exitCode = 1;
}
