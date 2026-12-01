import { memo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Check, Copy, Download } from 'lucide-react';
import c from 'react-syntax-highlighter/dist/esm/languages/prism/c';
import cpp from 'react-syntax-highlighter/dist/esm/languages/prism/cpp';
import java from 'react-syntax-highlighter/dist/esm/languages/prism/java';
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript';
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript';
import sql from 'react-syntax-highlighter/dist/esm/languages/prism/sql';
import markup from 'react-syntax-highlighter/dist/esm/languages/prism/markup';
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css';
import csharp from 'react-syntax-highlighter/dist/esm/languages/prism/csharp';
import go from 'react-syntax-highlighter/dist/esm/languages/prism/go';
import rust from 'react-syntax-highlighter/dist/esm/languages/prism/rust';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';
import yaml from 'react-syntax-highlighter/dist/esm/languages/prism/yaml';
import markdownLang from 'react-syntax-highlighter/dist/esm/languages/prism/markdown';
import { copyText, downloadText, LANGUAGE_LABELS } from '../lib/format';
import { api } from '../lib/api';

SyntaxHighlighter.registerLanguage('c', c);
SyntaxHighlighter.registerLanguage('cpp', cpp);
SyntaxHighlighter.registerLanguage('java', java);
SyntaxHighlighter.registerLanguage('python', python);
SyntaxHighlighter.registerLanguage('javascript', javascript);
SyntaxHighlighter.registerLanguage('typescript', typescript);
SyntaxHighlighter.registerLanguage('sql', sql);
SyntaxHighlighter.registerLanguage('html', markup);
SyntaxHighlighter.registerLanguage('markup', markup);
SyntaxHighlighter.registerLanguage('css', css);
SyntaxHighlighter.registerLanguage('csharp', csharp);
SyntaxHighlighter.registerLanguage('go', go);
SyntaxHighlighter.registerLanguage('rust', rust);
SyntaxHighlighter.registerLanguage('bash', bash);
SyntaxHighlighter.registerLanguage('json', json);
SyntaxHighlighter.registerLanguage('yaml', yaml);
SyntaxHighlighter.registerLanguage('markdown', markdownLang);

const EXT: Record<string, string> = {
  c: 'c',
  cpp: 'cpp',
  java: 'java',
  python: 'py',
  javascript: 'js',
  typescript: 'ts',
  sql: 'sql',
  html: 'html',
  css: 'css',
  csharp: 'cs',
  go: 'go',
  rust: 'rs',
  json: 'json',
  bash: 'sh',
  yaml: 'yml',
  markdown: 'md',
};

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);
  const label = LANGUAGE_LABELS[language] ?? (language === 'text' ? 'Code' : language);
  const ext = EXT[language] ?? 'txt';

  const onCopy = async () => {
    await copyText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="code-shell">
      <div className="code-head">
        <span>{label}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => downloadText(`snippet.${ext}`, code)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            <Download size={12} />
            Save
          </button>
        </div>
      </div>
      <SyntaxHighlighter
        language={language}
        style={oneDark}
        customStyle={{ margin: 0, background: 'transparent', padding: '14px 16px', fontSize: '12.5px' }}
        codeTagProps={{ style: { fontFamily: 'JetBrains Mono, Cascadia Code, Consolas, monospace' } }}
        wrapLongLines={false}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

async function openLink(href: string | undefined): Promise<void> {
  if (!href) return;
  if (!/^https?:/i.test(href)) return;
  try {
    await api.app.openExternal(href);
  } catch {
    /* invalid or blocked link */
  }
}

export const Markdown = memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const text = String(children ?? '').replace(/\n$/, '');
            const match = /language-([\w-]+)/.exec(className ?? '');
            if (!match && !text.includes('\n')) {
              return <code>{children}</code>;
            }
            return <CodeBlock code={text} language={match?.[1] ?? 'text'} />;
          },
          a: ({ href, children }) => (
            <a
              href={href}
              onClick={(event) => {
                event.preventDefault();
                void openLink(href);
              }}
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});

export function InlineMarkdown({ children }: { children: ReactNode }) {
  return <span className="md inline">{children}</span>;
}
