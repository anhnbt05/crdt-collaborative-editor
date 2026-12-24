import { assistantMessages as copy } from '../model/messages';
import type { WebSource } from '../model/sources';

export default function WebSources({ sources }: { sources: WebSource[] }) {
  if (!sources.length) return null;
  return (
    <nav className="ai-web-sources" aria-label={copy.webSources}>
      <span>{copy.sources}</span>
      <ul>
        {sources.map(source => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noopener noreferrer" title={source.title}>
              {source.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
