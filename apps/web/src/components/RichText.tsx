import { Fragment, type ReactNode } from 'react';
import { Text, type TextProps } from '@chakra-ui/react';

const BOLD_PATTERN = /\*\*([\s\S]+?)\*\*/g;

/**
 * Renders inline markdown-style bold markers (`**text**`) as real <strong>
 * elements so LLM responses do not show raw asterisks in the UI.
 */
function renderInlineRichText(line: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const pattern = new RegExp(BOLD_PATTERN.source, 'g');

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    nodes.push(
      <strong key={`${match.index}-${nodes.length}`}>{match[1]}</strong>
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes;
}

interface RichTextProps extends TextProps {
  text: string;
}

function RichText({ text, ...props }: RichTextProps) {
  const lines = text.split('\n');
  return (
    <Text {...props}>
      {lines.map((line, index) => (
        <Fragment key={index}>
          {index > 0 ? <br /> : null}
          {renderInlineRichText(line)}
        </Fragment>
      ))}
    </Text>
  );
}

export default RichText;
