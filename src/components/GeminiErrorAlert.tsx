import React from 'react';
import { splitGeminiErrorMessage } from '../utils/clientGemini.ts';

interface GeminiErrorAlertProps {
  error: string;
  className?: string;
  action?: React.ReactNode;
}

export const GeminiErrorAlert: React.FC<GeminiErrorAlertProps> = ({
  error,
  className = '',
  action,
}) => {
  const { summary, technicalDetail } = splitGeminiErrorMessage(error);

  return (
    <div role="alert" className={className}>
      <div className={action ? 'flex flex-wrap items-start justify-between gap-3' : ''}>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-relaxed">{summary}</p>
          {technicalDetail && (
            <p
              dir="ltr"
              className="mt-1.5 border-t border-current/15 pt-1.5 text-left font-mono text-[11px] font-normal leading-snug opacity-80 break-words"
            >
              {technicalDetail}
            </p>
          )}
        </div>
        {action}
      </div>
    </div>
  );
};
