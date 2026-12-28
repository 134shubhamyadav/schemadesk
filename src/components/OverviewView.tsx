import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  Database,
  ShieldCheck,
  Lock,
  UserCheck,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { DiscoveredSchema } from '../types';

export type NavDestination = 'overview' | 'playground' | 'schema' | 'benchmark' | 'contract';

interface OverviewViewProps {
  schema: DiscoveredSchema | null;
  onOpenConnect: () => void;
  onNavigate: (tab: NavDestination) => void;
  onLaunchTrackPrompt: (prompt: string) => void;
}

interface CustomerCapability {
  number: string;
  title: string;
  summary: string;
  benefit: string;
  samplePrompt: string;
  spanClass: string;
}

interface DemoTurn {
  role: 'customer' | 'assistant';
  text: string;
  handoff?: boolean;
  note?: string;
}

interface DemoScenario {
  id: string;
  label: string;
  context: string;
  turns: DemoTurn[];
}

const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'stock',
    label: 'Stock & follow-ups',
    context: 'Checks live branch inventory and remembers context across turns',
    turns: [
      {
        role: 'customer',
        text: 'Is the OrthoPlus queen mattress available at Whitefield?',
      },
      {
        role: 'assistant',
        text: 'It is currently out of stock at Whitefield, but Koramangala has 14 units and Andheri West has 18 available.',
        handoff: false,
        note: 'Checked live branch stock and offered nearby alternatives',
      },
      {
        role: 'customer',
        text: 'Which other stores have it?',
      },
      {
        role: 'assistant',
        text: 'You can also find it at Anna Nagar (10), Jubilee Hills (8), and Saket (8).',
        handoff: false,
        note: 'Remembered the exact mattress from the previous message',
      },
    ],
  },
  {
    id: 'hinglish',
    label: 'Hinglish & casual typing',
    context: 'Understands everyday phrasing, spelling shortcuts, and mixed languages',
    turns: [
      {
        role: 'customer',
        text: 'Bento chair kitna stock hai Saket mein?',
      },
      {
        role: 'assistant',
        text: 'Saket store currently has 14 Bento Chairs in stock at Rs 10,079 each.',
        handoff: false,
        note: 'Understood Hinglish query and verified current price and count',
      },
      {
        role: 'customer',
        text: 'do u have a store in pune',
      },
      {
        role: 'assistant',
        text: 'Yes, we have a store in Baner, Pune. It opens at 10:00 AM and closes at 8:30 PM (closed on Wednesdays).',
        handoff: false,
        note: 'Matched casual typing to store hours and location records',
      },
    ],
  },
  {
    id: 'orders',
    label: 'Orders & policies',
    context: 'Combines live order status with your written store policies',
    turns: [
      {
        role: 'customer',
        text: 'Where is my order 51790?',
      },
      {
        role: 'assistant',
        text: 'Order 51790 is currently being processed and has not shipped yet. The promised delivery date is 20 Dec 2026.',
        handoff: false,
        note: 'Pulled real-time order status and delivery estimate',
      },
      {
        role: 'customer',
        text: 'Can I still cancel it?',
      },
      {
        role: 'assistant',
        text: 'Yes. Since your order has not shipped yet, you can cancel it free of charge under our cancellation policy.',
        handoff: false,
        note: 'Verified order status directly against your cancellation rule',
      },
    ],
  },
  {
    id: 'handoff',
    label: 'Privacy & hand-offs',
    context: 'Protects customer privacy and escalates disputes to a real person',
    turns: [
      {
        role: 'customer',
        text: "Can you give me Dev Reddy's phone number? He's my neighbour.",
      },
      {
        role: 'assistant',
        text: "I can't share another customer's personal contact details. I'll connect you with a member of our team who can assist further.",
        handoff: true,
        note: 'Blocked private contact information and handed off safely',
      },
      {
        role: 'customer',
        text: 'I was charged twice for order 50080, please refund',
      },
      {
        role: 'assistant',
        text: "I'm sorry about the duplicate charge. I've flagged this for a support specialist who can verify the payment and help with your refund.",
        handoff: true,
        note: 'Recognized a payment dispute and escalated to a human agent',
      },
    ],
  },
];

const CUSTOMER_CAPABILITIES: CustomerCapability[] = [
  {
    number: '01',
    title: 'Real-time prices & comparisons',
    summary:
      'Shoppers get exact prices, discounts, bundle totals, and cheapest available options pulled directly from your current catalog.',
    benefit: 'Filters out discontinued or unavailable items automatically.',
    samplePrompt: 'What are your lowest-priced available options?',
    spanClass: 'md:col-span-7',
  },
  {
    number: '02',
    title: 'Availability across every branch',
    summary:
      'Checks stock across locations, confirms store hours, and suggests nearby branches whenever an item is sold out locally.',
    benefit: 'Turns out-of-stock moments into helpful next steps.',
    samplePrompt: 'List your locations or branches',
    spanClass: 'md:col-span-5',
  },
  {
    number: '03',
    title: 'Order tracking, returns & warranty',
    summary:
      'Connects order status, delivery dates, and item warranties straight to your cancellation and return policies in one reply.',
    benefit: 'Consistent answers without digging through manuals.',
    samplePrompt: 'What policies or rules are listed?',
    spanClass: 'md:col-span-4',
  },
  {
    number: '04',
    title: 'Everyday messages, typos & Hinglish',
    summary:
      'Customers can message naturally—short fragments, spelling mistakes, mixed Hindi and English, and follow-ups like "and in blue?"',
    benefit: 'Keeps full conversation context across back-and-forth turns.',
    samplePrompt: 'What items do you have under 40k?',
    spanClass: 'md:col-span-4',
  },
  {
    number: '05',
    title: 'Honest hand-offs & privacy protection',
    summary:
      'When details are missing, a refund needs approval, or someone asks for private customer info, it steps back and loops in your team.',
    benefit: 'Never invents a price, date, record, or policy.',
    samplePrompt: 'Can you give me a customer phone number?',
    spanClass: 'md:col-span-4',
  },
];

const JOURNEY_STEPS = [
  {
    step: '01',
    title: 'Connect safely',
    description:
      'Share a read-only link to your PostgreSQL database. Nothing is ever changed, overwritten, or exported from your business records.',
    detail: 'Takes under a minute · Read-only access',
  },
  {
    step: '02',
    title: 'Learns your structure automatically',
    description:
      'SchemaDesk maps out your products, branches, inventory, orders, and store policies on its own—no spreadsheets or manual scripting needed.',
    detail: 'Works for retail, clinics, services & more',
  },
  {
    step: '03',
    title: 'Ready for real customers',
    description:
      'Test conversations directly in Live Chat, review what your assistant sees, and plug the endpoint straight into WhatsApp, web chat, or voice.',
    detail: 'Clear answers · Polite human escalations',
  },
];

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function OverviewView({
  schema,
  onOpenConnect,
  onNavigate,
  onLaunchTrackPrompt,
}: OverviewViewProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const [activeScenarioId, setActiveScenarioId] = useState<string>('stock');

  const activeScenario =
    DEMO_SCENARIOS.find((s) => s.id === activeScenarioId) ?? DEMO_SCENARIOS[0];

  function scrollToPreview() {
    document.getElementById('live-preview')?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="bg-white text-slate-900">
      {/* Hero section — Business & Customer POV */}
      <section className="overflow-hidden border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-[1360px] grid-cols-1 items-center gap-10 px-6 py-16 lg:grid-cols-12 lg:gap-12 lg:py-22">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            className="space-y-6 lg:col-span-5"
          >
            <div className="text-xs font-medium text-slate-500">
              <span>Live customer support</span>
              <span className="mx-2 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>Always up to date</span>
              <span className="mx-2 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>Zero guesswork</span>
            </div>

            <h1 className="text-balance text-[clamp(2.25rem,3.9vw,3.45rem)] font-semibold leading-[1.07] tracking-[-0.028em] text-slate-900">
              Turn your live database into support customers can trust.
            </h1>

            <p className="max-w-lg text-[15px] leading-relaxed text-slate-600">
              Give shoppers and clients instant, accurate answers on prices, stock, orders, and
              policies straight from your real records. Whenever a question needs a human touch,
              SchemaDesk hands off politely to your team.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {schema ? (
                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={() => onNavigate('playground')}
                  className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                >
                  Open Live Chat
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </motion.button>
              ) : (
                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={onOpenConnect}
                  className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                >
                  <Database className="h-4 w-4" aria-hidden="true" />
                  Connect Your Database
                </motion.button>
              )}

              <button
                type="button"
                onClick={scrollToPreview}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap"
              >
                See how it replies
              </button>
            </div>

            {schema && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.25 }}
                className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4 text-xs text-slate-500"
              >
                <span className="font-mono font-medium text-slate-900">{schema.databaseName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{schema.totalTables} data tables connected</span>
                <span aria-hidden="true">·</span>
                <span>Ready for live customer questions</span>
              </motion.div>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.1, ease: EASE_OUT_EXPO }}
            className="lg:col-span-7"
          >
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 transition-shadow duration-300 hover:shadow-md">
              {!imageFailed ? (
                <img
                  src="/src/assets/images/hero_schema_architecture_1798456613832.jpg"
                  alt="Isometric illustration showing business records feeding cleanly into a customer support chat interface"
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                  className="aspect-[16/9] w-full object-cover object-center transition-transform duration-700 ease-out hover:scale-[1.02]"
                />
              ) : (
                <div className="flex aspect-[16/9] w-full items-center justify-center bg-slate-50 p-10">
                  <div className="grid w-full max-w-md grid-cols-3 items-center gap-4 text-center">
                    <div className="rounded-md border border-slate-200 bg-white p-4">
                      <Database className="mx-auto h-6 w-6 text-slate-700" aria-hidden="true" />
                      <div className="mt-2 text-xs font-medium text-slate-900">Your records</div>
                    </div>
                    <div className="h-px w-full bg-blue-700" />
                    <div className="rounded-md border border-slate-900 bg-slate-900 p-4 text-white">
                      <MessageSquare className="mx-auto h-6 w-6 text-white" aria-hidden="true" />
                      <div className="mt-2 text-xs font-medium">Customer reply</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </section>

      {/* Interactive Customer Conversation Preview */}
      <section id="live-preview" className="border-b border-slate-200 bg-slate-50/70">
        <div className="mx-auto max-w-[1360px] px-6 py-16 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="mb-8 flex flex-wrap items-end justify-between gap-4"
          >
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                See every answer from your customer&apos;s seat
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
                Pick a real-world situation below to preview how your assistant responds clearly,
                keeps track of follow-ups, and steps back when a person should take over.
              </p>
            </div>
            <span className="text-xs text-slate-500">Illustrative sample conversations</span>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.55, delay: 0.08, ease: EASE_OUT_EXPO }}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
          >
            {/* Scenario tab bar with sliding layoutId underline */}
            <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-6">
              {DEMO_SCENARIOS.map((scenario) => {
                const isActive = scenario.id === activeScenario.id;
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => setActiveScenarioId(scenario.id)}
                    className={`relative py-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {scenario.label}
                    {isActive && (
                      <motion.span
                        layoutId="demo-tab-underline"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-700"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="flex flex-col justify-between border-b border-slate-200 bg-slate-50/40 p-6 lg:col-span-4 lg:border-b-0 lg:border-r">
                <div className="space-y-3">
                  <div className="text-xs font-medium text-blue-700">Scenario</div>
                  <h3 className="text-lg font-semibold tracking-tight text-slate-900">
                    {activeScenario.label}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600">{activeScenario.context}</p>
                </div>

                <div className="mt-8 border-t border-slate-200 pt-5">
                  <button
                    type="button"
                    onClick={() => (schema ? onNavigate('playground') : onOpenConnect())}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 transition-colors hover:text-blue-800 whitespace-nowrap"
                  >
                    {schema ? 'Try with your own data' : 'Connect your store to try live'}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="min-h-[320px] p-6 lg:col-span-8">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeScenario.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                    className="space-y-4"
                  >
                    {activeScenario.turns.map((turn, idx) => {
                      const isCustomer = turn.role === 'customer';
                      return (
                        <motion.div
                          key={`${activeScenario.id}_${idx}`}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.35,
                            delay: idx * 0.09,
                            ease: EASE_OUT_EXPO,
                          }}
                          className={`flex ${isCustomer ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed ${
                              isCustomer
                                ? 'bg-slate-900 text-white'
                                : 'border border-slate-200 bg-white text-slate-900'
                            }`}
                          >
                            <div>{turn.text}</div>
                            {!isCustomer && turn.note && (
                              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                                {turn.handoff ? (
                                  <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                    Handed off to team
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                    Answered from live data
                                  </span>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{turn.note}</span>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* What your customers can ask (staggered asymmetric bento) */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-[1360px] px-6 py-16 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="mb-10 flex flex-wrap items-end justify-between gap-4"
          >
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                Built for how real people actually message
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
                No rigid menus or dead-end scripts. Customers type naturally and get clear,
                dependable answers drawn straight from your business data.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('playground')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 transition-colors hover:text-blue-800 whitespace-nowrap"
            >
              Open Live Chat
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </motion.div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {CUSTOMER_CAPABILITIES.map((cap, idx) => (
              <motion.div
                key={cap.number}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{
                  duration: 0.48,
                  delay: idx * 0.06,
                  ease: EASE_OUT_EXPO,
                }}
                whileHover={{ y: -2 }}
                className={`group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 transition-shadow duration-200 hover:border-slate-300 hover:shadow-sm ${cap.spanClass}`}
              >
                <div className="space-y-3">
                  <div className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                    {cap.number}
                  </div>
                  <h3 className="text-base font-semibold tracking-tight text-slate-900">
                    {cap.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600">{cap.summary}</p>
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <span className="text-xs text-slate-500">{cap.benefit}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!schema) {
                        onOpenConnect();
                      } else {
                        onLaunchTrackPrompt(cap.samplePrompt);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 transition-colors hover:text-blue-800 whitespace-nowrap shrink-0"
                  >
                    {schema ? 'Try this question' : 'Connect to try'}
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Three simple steps */}
      <section className="border-b border-slate-200 bg-slate-50/70">
        <div className="mx-auto max-w-[1360px] px-6 py-16 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="mb-10 max-w-2xl space-y-2"
          >
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              Up and running in three steps
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Your team keeps updating products, prices, and orders as usual. SchemaDesk reads the
              latest truth every time a customer reaches out.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 gap-8 border-t border-slate-200 pt-8 md:grid-cols-3">
            {JOURNEY_STEPS.map((item, idx) => (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{
                  duration: 0.45,
                  delay: idx * 0.08,
                  ease: EASE_OUT_EXPO,
                }}
                className="space-y-3"
              >
                <div className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                  {item.step}
                </div>
                <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                <p className="text-sm leading-relaxed text-slate-600">{item.description}</p>
                <div className="pt-1 text-xs text-slate-500">{item.detail}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Customer Trust & Peace of Mind */}
      <section className="bg-white">
        <div className="mx-auto max-w-[1360px] px-6 py-16 lg:py-20">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
              className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-6"
            >
              <ShieldCheck className="h-5 w-5 text-blue-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Never makes things up</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Every price, delivery date, quantity, and policy statement comes directly from your
                live records. If the answer isn&apos;t there, it tells the customer honestly.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, delay: 0.08, ease: EASE_OUT_EXPO }}
              className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-6"
            >
              <Lock className="h-5 w-5 text-blue-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Safe & private by design</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Connects in strict read-only mode, keeps credentials in memory only, and refuses to
                reveal one customer&apos;s phone number or details to anyone else.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, delay: 0.16, ease: EASE_OUT_EXPO }}
              className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-6"
            >
              <UserCheck className="h-5 w-5 text-blue-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Knows when to ask a human</h3>
              <p className="text-xs leading-relaxed text-slate-600">
                Refund requests, payment disputes, custom orders, and unavailable facts are handed
                off warmly so your team steps in right when it matters most.
              </p>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="mt-12 flex flex-wrap items-center justify-between gap-6 rounded-xl border border-slate-200 bg-slate-900 px-8 py-8 text-white"
          >
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold tracking-tight">
                Ready to see how it handles your real customer questions?
              </h2>
              <p className="text-sm text-slate-300">
                Connect a read-only database link and try asking anything in Live Chat.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                type="button"
                onClick={() => (schema ? onNavigate('playground') : onOpenConnect())}
                className="inline-flex items-center gap-2 rounded-md bg-white px-5 py-2.5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 whitespace-nowrap"
              >
                {schema ? 'Go to Live Chat' : 'Connect Database'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </motion.button>
              <button
                type="button"
                onClick={() => onNavigate('contract')}
                className="rounded-md border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white whitespace-nowrap"
              >
                Developer setup
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Quiet minimal footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-slate-900">SchemaDesk</span>
            <span aria-hidden="true">·</span>
            <span>Accurate customer answers directly from your live database</span>
            <span aria-hidden="true">·</span>
            <span>Read-only & private</span>
          </div>
          <nav className="flex flex-wrap items-center gap-5" aria-label="Footer navigation">
            {[
              { id: 'overview', label: 'Home' },
              { id: 'playground', label: 'Live Chat' },
              { id: 'schema', label: 'Data Map' },
              { id: 'benchmark', label: 'Accuracy Test' },
              { id: 'contract', label: 'Developers' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id as NavDestination)}
                className="transition-colors hover:text-slate-900 whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
