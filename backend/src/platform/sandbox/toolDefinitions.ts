const FILE_PATH = {
  type: "string",
  description: "Path relative to the workspace.",
} as const;

export const READ_TOOL_DEFINITION = {
  name: "Read",
  description:
    "Read a file from the workspace or from /mnt/skills/{scope}/{name}/. Text comes with line numbers and in parts of up to 2,000 lines; go on with offset. Also shows pictures (PNG, JPEG, GIF, WebP), gives the text of PDF files, and lists what is in a folder.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Relative path in workspace or absolute path in /mnt/skills/.",
      },
      offset: {
        type: "integer",
        minimum: 1,
        description: "Optional 1-indexed line number to start reading from.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        description: "Optional maximum number of lines to read.",
      },
    },
    required: ["path"],
  },
} as const;

export const WRITE_TOOL_DEFINITION = {
  name: "Write",
  description:
    "Write text to a file in the workspace. Creates the file and its folders, or replaces what was there. Change part of a file with Edit instead.",
  input_schema: {
    type: "object",
    properties: {
      path: FILE_PATH,
      content: {
        type: "string",
        description: "Text content to write.",
      },
    },
    required: ["path", "content"],
  },
} as const;

const EDIT_PROPERTIES = {
  oldString: {
    type: "string",
    description:
      "The text to replace, as it is in the file and without line numbers. It must be there only once, unless replaceAll is set.",
  },
  newString: {
    type: "string",
    description: "Replacement text.",
  },
  replaceAll: {
    type: "boolean",
    description: "If true, replace all occurrences instead of requiring a unique match.",
  },
} as const;

export const EDIT_TOOL_DEFINITION = {
  name: "Edit",
  description:
    "Replace text in a file of the workspace. Give one replacement with oldString and newString, or several for the same file with edits, which are made in order and all or none.",
  input_schema: {
    type: "object",
    properties: {
      path: FILE_PATH,
      ...EDIT_PROPERTIES,
      edits: {
        type: "array",
        description: "Several replacements in this file, instead of oldString and newString.",
        items: {
          type: "object",
          properties: EDIT_PROPERTIES,
          required: ["oldString", "newString"],
        },
      },
    },
    required: ["path"],
  },
} as const;

/** For models that are trained on this format, which are those of OpenAI. */
export const APPLY_PATCH_TOOL_DEFINITION = {
  name: "ApplyPatch",
  description: [
    "Add, change, move and delete files of the workspace with one patch, which is made whole or not at all:",
    "*** Begin Patch",
    "*** Update File: src/app.py",
    "*** Move to: src/main.py",
    "@@ def greet():",
    ' print("before")',
    '-print("Hi")',
    '+print("Hello")',
    "*** Add File: notes.txt",
    "+First line",
    "*** Delete File: old.txt",
    "*** End Patch",
    "'*** Move to:' and the text after '@@' are optional. Paths are relative to the workspace.",
  ].join("\n"),
  input_schema: {
    type: "object",
    properties: {
      patch: { type: "string", description: "The whole patch." },
    },
    required: ["patch"],
  },
} as const;

export const GLOB_TOOL_DEFINITION = {
  name: "Glob",
  description:
    "Find files inside the sandbox workspace matching a relative glob pattern (supports **, *, and ?).",
  input_schema: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "Relative POSIX glob pattern (e.g. '**/*.ts' or 'src/*.json').",
      },
      maxResults: {
        type: "integer",
        minimum: 1,
        description: "Optional maximum number of matching paths to return (default 100).",
      },
    },
    required: ["pattern"],
  },
} as const;

export const GREP_TOOL_DEFINITION = {
  name: "Grep",
  description:
    "Search the text of files in the workspace or in /mnt/skills/. Returns path, line number and line for each match. Prefer this to searching with Bash.",
  input_schema: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "JavaScript regular expression, matched line by line.",
      },
      path: {
        type: "string",
        description: "Optional file or folder to search. Without it, the whole workspace.",
      },
      include: {
        type: "string",
        description: "Optional glob for the files to search, such as '*.ts' or 'src/**/*.{js,ts}'.",
      },
      ignoreCase: { type: "boolean", description: "If true, case does not matter." },
      literal: {
        type: "boolean",
        description: "If true, pattern is plain text and not a regular expression.",
      },
      context: {
        type: "integer",
        minimum: 0,
        maximum: 10,
        description: "Optional number of lines to show around each match.",
      },
      maxResults: {
        type: "integer",
        minimum: 1,
        maximum: 500,
        description: "Optional maximum number of matches (default 100).",
      },
    },
    required: ["pattern"],
  },
} as const;

export const BASH_TOOL_DEFINITION = {
  name: "Bash",
  description:
    "Run a shell command in the isolated sandbox workspace and wait for its end. For a server, a watcher, a program that asks for input or anything slow, set background to true: the command goes on while you work, and you follow it with BashSession. All commands stop when your answer ends. Commands reach no site on the internet but those that npm and pip get packages from, unless you name it in sites.",
  input_schema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The shell command line string to run.",
      },
      workdir: {
        type: "string",
        description: "Optional folder in the workspace to run it in.",
      },
      timeoutSeconds: {
        type: "integer",
        minimum: 1,
        maximum: 600,
        description:
          "Optional time after which the command is stopped (default 120, or 600 in the background).",
      },
      sites: {
        type: "array",
        items: { type: "string" },
        description:
          "Other sites that the command has to reach, each as a host name such as github.com. The user is asked about each new one, so name only what it needs.",
      },
      background: {
        type: "boolean",
        description: "If true, return right away with an ID and leave the command running.",
      },
    },
    required: ["command"],
  },
} as const;

export const BASH_SESSION_TOOL_DEFINITION = {
  name: "BashSession",
  description:
    "Follow a command that Bash started in the background: see what it printed since you last looked and whether it is still running, type into it, or stop it.",
  input_schema: {
    type: "object",
    properties: {
      id: { type: "string", description: "The ID that Bash returned, such as cmd-1." },
      waitSeconds: {
        type: "integer",
        minimum: 0,
        maximum: 120,
        description: "How long to wait for the command to end before looking (default 5).",
      },
      input: {
        type: "string",
        description: "Optional text to type into the command. End it with a line break to send it.",
      },
      stop: { type: "boolean", description: "If true, stop the command." },
    },
    required: ["id"],
  },
} as const;

export const SEND_USER_FILE_TOOL_DEFINITION = {
  name: "SendUserFile",
  description: "Send a file from the sandbox workspace to the user as a downloadable attachment.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Relative path of file in workspace.",
      },
      title: {
        type: "string",
        description: "Optional title or label for the file.",
      },
    },
    required: ["path"],
  },
} as const;

export const SANDBOX_TOOLS = [
  READ_TOOL_DEFINITION,
  WRITE_TOOL_DEFINITION,
  EDIT_TOOL_DEFINITION,
  GLOB_TOOL_DEFINITION,
  GREP_TOOL_DEFINITION,
  BASH_TOOL_DEFINITION,
  BASH_SESSION_TOOL_DEFINITION,
  SEND_USER_FILE_TOOL_DEFINITION,
];

/** OpenAI's models from GPT-5 on are trained to change files with patches. */
const PREFERS_PATCHES = /(?:^|\/)(?:gpt-(?:[5-9]|\d\d)|codex)/i;

/** The tools for files and commands that suit a model best. */
export const sandboxToolsFor = (upstreamModelId: string) =>
  SANDBOX_TOOLS.map((tool) =>
    tool === EDIT_TOOL_DEFINITION && PREFERS_PATCHES.test(upstreamModelId)
      ? APPLY_PATCH_TOOL_DEFINITION
      : tool
  );
