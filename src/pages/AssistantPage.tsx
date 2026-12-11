import React, { useState } from 'react';
import { Crosshair, Database, Send, Trash2 } from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  dataSources?: string[];
  retrievedDataSummary?: Record<string, unknown>;
  error?: boolean;
}

const SUGGESTED_QUESTIONS = [
  'How can I travel from Tambaram to Chennai Central?',
  'Which buses can I take to reach Guindy?',
  'Tell me about Chennai MTC bus route 21G.',
  'Are there any active bus diversions or alerts in Chennai today?',
  'Which nearby bus stop can I use from my current location?',
];

export function AssistantPage() {
  const { systemId, userGeo, requestUserLocation } = useTransit();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [shareLocation, setShareLocation] = useState(false);

  const sendMessage = async (questionText: string) => {
    const clean = questionText.trim();
    if (!clean || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      let lat = userGeo.lat ?? undefined;
      let lon = userGeo.lon ?? undefined;
      if (shareLocation && (lat === undefined || lon === undefined)) {
        const coords = await requestUserLocation();
        if (coords) {
          lat = coords.lat;
          lon = coords.lon;
        }
      }

      const res = await transitApi.askAssistant({
        question: clean,
        history: messages.map((m) => ({ role: m.role, content: m.content })),
        system: systemId,
        userLat: shareLocation ? lat : undefined,
        userLon: shareLocation ? lon : undefined,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.answer,
          dataSources: res.dataSources,
          retrievedDataSummary: res.retrievedDataSummary,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI Travel Assistant.';
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: msg,
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-8.5rem)] min-h-[520px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            AI Travel Assistant
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Powered by Gemini on the server · Grounded in live Reclaim City &amp; Chennai MTC APIs
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={shareLocation}
              onChange={(e) => {
                setShareLocation(e.target.checked);
                if (e.target.checked && userGeo.lat === null) {
                  requestUserLocation();
                }
              }}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Share GPS</span>
          </label>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Chat Messages Viewport */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {messages.length === 0 ? (
          <div className="py-6 space-y-6">
            <div className="space-y-2 max-w-xl">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Ask about Chennai MTC routes, journeys, stops, or live alerts
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Every answer retrieves real route, timetable, journey, or GTFS-Realtime data from Reclaim City first before explaining your options.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Suggested Questions
              </p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendMessage(q)}
                    className="text-left px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-blue-500 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed space-y-2.5 ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : msg.error
                      ? 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                      : 'bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              >
                <div className="whitespace-pre-wrap">{msg.content}</div>

                {msg.dataSources && msg.dataSources.length > 0 && (
                  <details className="pt-2 border-t border-slate-200/80 dark:border-slate-700 text-xs">
                    <summary className="cursor-pointer font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Verified Data Sources ({msg.dataSources.length})</span>
                    </summary>
                    <div className="mt-2 space-y-1.5 text-slate-600 dark:text-slate-400">
                      <ul className="list-disc pl-4 space-y-0.5">
                        {msg.dataSources.map((src) => (
                          <li key={src} className="font-mono text-[11px]">
                            {src}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </details>
                )}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
              Querying live transit APIs and generating grounded explanation...
            </div>
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex gap-2.5"
      >
        <label htmlFor="ai-chat-input" className="sr-only">
          Ask a transit question
        </label>
        <input
          id="ai-chat-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask e.g. How can I travel from Tambaram to Velachery?"
          disabled={loading}
          className="flex-1 h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
