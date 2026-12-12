'use client';

import { useDocumentTitle } from '@/hooks/useDocumentTitle';

import { useState } from 'react';
import Link from 'next/link';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import {
  IconActivity,
  IconBarbell,
  IconBattery2,
  IconBolt,
  IconChartBar,
  IconChevronDown,
  IconChevronRight,
  IconFlame,
  IconGauge,
  IconListDetails,
  IconMeat,
  IconPill,
  IconRuler,
  IconShieldCheck,
  IconStar,
  IconWaveSine,
} from '@tabler/icons-react';
import {
  ArticleHeader,
  ArticlePage,
  ArticleSection,
  ContentCard,
  IconBadge,
  TermNote,
  type PlainTerm,
} from '@/components/learn/ArticleKit';
import { ListGroup, ListRow } from '@/components/ui/ListRow';

interface ScienceConcept {
  title: string;
  source: string;
  icon: TablerIcon;
  /** Acronyms this card introduces, explained in plain words once per page. */
  terms?: Array<{ term: PlainTerm; fullName: string }>;
  explanation: string;
  application: string;
  link?: string;
  deepDive: {
    title: string;
    sections: Array<{ heading: string; content: string }>;
  };
}

const scienceConcepts: ScienceConcept[] = [
  {
    title: 'Volume landmarks (MEV, MAV, MRV)',
    source: 'Renaissance Periodization',
    terms: [
      { term: 'MEV', fullName: 'minimum effective volume' },
      { term: 'MAV', fullName: 'maximum adaptive volume' },
      { term: 'MRV', fullName: 'maximum recoverable volume' },
    ],
    icon: IconChartBar,
    explanation: 'These ranges estimate a starting dose of weekly work, a productive middle range and an upper range that may be hard to recover from.',
    application: 'Use weekly set totals alongside your performance and recovery. The boundaries are adjustable estimates.',
    deepDive: {
      title: 'Understanding volume landmarks',
      sections: [
        {
          heading: 'What is MEV (minimum effective volume)?',
          content: 'You can make progress below the suggested minimum. Training experience, exercise selection and effort all affect the amount of work that helps.',
        },
        {
          heading: 'The MAV sweet spot',
          content: 'The middle of a range is a planning guide. Look for repeatable progress with manageable fatigue.',
        },
        {
          heading: 'Understanding MRV (maximum recoverable volume)',
          content: 'Recovery capacity changes with sleep, stress, food and the rest of your program. A single week above a target does not establish overtraining.',
        },
        {
          heading: 'Practical application',
          content: 'Keep volume steady while performance improves. If progress stalls, review recovery and effort before experimenting with a small change in weekly sets.',
        },
      ],
    },
  },
  {
    title: 'Stimulus-to-fatigue ratio (SFR)',
    source: 'Dr. Mike Israetel',
    icon: IconBolt,
    explanation: 'Not all exercises are equal. A machine fly gives great chest stimulus with minimal fatigue to recover from. A barbell bench press stimulates chest but also taxes shoulders, triceps, and CNS.',
    application: 'When building your program, we prioritize high-SFR exercises (machines, cables, isolation work) later in training blocks when fatigue is high, saving low-SFR compounds for when you\'re fresh.',
    deepDive: {
      title: 'Maximizing your training efficiency',
      sections: [
        {
          heading: 'What is stimulus-to-fatigue ratio?',
          content: 'SFR measures how much muscle-building stimulus an exercise provides relative to the systemic and local fatigue it generates. A high-SFR exercise gives you lots of growth stimulus while being easy to recover from. A low-SFR exercise may stimulate growth but also generates significant fatigue that impacts other training.',
        },
        {
          heading: 'High-SFR exercises',
          content: 'Machine exercises, cables, and isolation movements typically have high SFR. A cable fly, for example, provides excellent chest stimulus through a full range of motion with minimal stress on shoulders, triceps, or CNS. These exercises let you accumulate volume without accumulating excessive fatigue.',
        },
        {
          heading: 'Low-SFR exercises',
          content: 'Heavy compound movements like barbell squats, deadlifts, and bench press have lower SFR. While they\'re excellent for strength and do stimulate hypertrophy, they also generate substantial systemic fatigue, CNS stress, and can limit recovery for other training. This doesn\'t make them bad—just different tools for different situations.',
        },
        {
          heading: 'Strategic exercise selection',
          content: 'Early in a training block when you\'re fresh, low-SFR compounds are fine—you can recover from them. As fatigue accumulates through the training block, shifting toward higher-SFR exercises lets you maintain training stimulus while managing fatigue. This is why smart programs often swap barbell movements for machine variations as the training block progresses.',
        },
      ],
    },
  },
  {
    title: 'S-tier exercise scoring',
    source: 'Hypertrophy research',
    icon: IconStar,
    explanation: 'Exercise tiers summarize training preferences such as stability and ease of progression. Your comfort and results matter more than a ranking.',
    application: 'Use these app ratings to narrow the choices. Pick movements you can repeat with consistent technique.',
    deepDive: {
      title: 'The exercise tier system explained',
      sections: [
        {
          heading: 'What makes an S-tier exercise?',
          content: 'Exercises score highly across multiple factors: they provide excellent stimulus to the target muscle through a full range of motion, have favorable resistance curves that match muscle strength profiles, generate manageable fatigue, and are joint-friendly for long-term training. Not every great exercise is S-tier for every person—individual anatomy matters.',
        },
        {
          heading: 'The tier breakdown',
          content: 'S-tier: Best-in-class exercises with optimal stimulus and favorable fatigue profiles. A-tier: Excellent exercises with minor tradeoffs. B-tier: Good exercises that work but may have suboptimal resistance curves or higher injury risk. C-tier: Exercises that technically work the muscle but have significant drawbacks.',
        },
        {
          heading: 'Examples by muscle group',
          content: 'Chest S-tier: Machine chest press, cable fly, dumbbell press. Back S-tier: Chest-supported rows, lat pulldown, cable row. Quads S-tier: Leg press, hack squat, leg extension. These exercises let you load the target muscle heavily through a full ROM with manageable injury risk.',
        },
        {
          heading: 'When to use lower-tier exercises',
          content: 'Lower-tier exercises aren\'t useless—they may be necessary for variety, addressing specific weaknesses, or working around equipment limitations. A B-tier exercise done consistently beats an S-tier exercise you can\'t access. The tier system is a guide, not a rigid rule.',
        },
      ],
    },
  },
  {
    title: 'Muscle fiber type dominance',
    source: 'Exercise physiology research',
    icon: IconActivity,
    explanation: 'Muscles contain a mixture of fiber types. A muscle name cannot tell us your individual mix or ideal rep range.',
    application: 'Suggested ranges are starting points. You can choose another range that lets you train the target muscle with good control.',
    deepDive: {
      title: 'Training by fiber type',
      sections: [
        {
          heading: 'Fast-twitch vs. slow-twitch fibers',
          content: 'Type I (slow-twitch) fibers are endurance-oriented: they resist fatigue but produce less force. Type II (fast-twitch) fibers are powerful but fatigue quickly. Most muscles contain both types, but the ratio varies significantly between muscle groups and individuals.',
        },
        {
          heading: 'Muscle-specific fiber composition',
          content: 'The proportions of different fibers vary across people, muscles and regions within a muscle.',
        },
        {
          heading: 'Rep range implications',
          content: 'A range of loads can support hypertrophy. With lighter weights, reaching a challenging effort may require many more repetitions.',
        },
        {
          heading: 'Individual variation',
          content: 'Keep the movement and technique consistent when comparing weeks. A gain in reps cannot identify your fiber type.',
        },
      ],
    },
  },
  {
    title: 'Evidence-based protein requirements',
    source: 'Morton and colleagues',
    icon: IconMeat,
    explanation: 'A large analysis of resistance training studies found diminishing average gains in fat-free mass around 1.6 g of protein per kilogram per day.',
    application: 'The calculator provides an adjustable target. Your needs can vary with energy intake, training and medical history.',
    deepDive: {
      title: 'The science of protein intake',
      sections: [
        {
          heading: 'The research consensus',
          content: 'The average response in a study cannot determine an individual requirement. Morton and colleagues studied healthy adults performing resistance training.',
        },
        {
          heading: 'Protein timing and distribution',
          content: 'Planning meals with a source of protein can make it easier to reach a daily target. Choose a schedule you can maintain.',
        },
        {
          heading: 'Protein during a deficit',
          content: 'During weight loss, resistance training and adequate protein can help preserve lean tissue. A dietitian can help personalize a plan.',
        },
        {
          heading: 'Protein quality matters',
          content: 'A varied diet can include protein from dairy, eggs, legumes, soy, fish or meat. Choose foods that meet your needs and preferences.',
        },
      ],
    },
  },
  {
    title: 'Autoregulation with RPE/RIR',
    source: 'Powerlifting and sports science',
    terms: [
      { term: 'RPE', fullName: 'rate of perceived exertion' },
      { term: 'RIR', fullName: 'reps in reserve' },
    ],
    icon: IconGauge,
    explanation: 'RPE and RIR let you train to appropriate intensity based on how you feel that day, not a fixed percentage of your one-rep max (1RM) that ignores recovery state.',
    application: 'The app can vary the target across a block. Record how many reps you actually had left. Training to failure on every set is unnecessary.',
    deepDive: {
      title: 'Training by feel, backed by science',
      sections: [
        {
          heading: 'What is RPE/RIR?',
          content: 'RPE is a 1-10 scale where 10 is maximum effort. RIR counts how many more reps you could have done. They\'re inversely related: RPE 10 = 0 RIR (failure), RPE 8 = 2 RIR, RPE 7 = 3 RIR. RIR is often more intuitive for lifters to gauge.',
        },
        {
          heading: 'Why autoregulation works',
          content: 'Your strength fluctuates daily based on sleep, stress, nutrition, and accumulated fatigue. Percentage-based programs assume your 1RM is constant—it\'s not. Autoregulation lets you push harder on good days and back off on bad days while still hitting appropriate intensity. This leads to better long-term progress and fewer injuries.',
        },
        {
          heading: 'Learning to rate accurately',
          content: 'Accurate RPE/RIR assessment takes practice. Beginners often underestimate how many reps they have left. Film your sets and occasionally test to failure (safely) to calibrate your sense. Signs you\'re at true 1-2 RIR: bar speed significantly slows, form starts to break down, you\'re genuinely uncertain if you could complete another rep.',
        },
        {
          heading: 'Programming with RPE/RIR',
          content: 'A typical training block progression: Week 1 at 3 RIR (moderate effort), Week 2-3 at 2 RIR, Week 4-5 at 1 RIR, with occasional 0 RIR sets on the last set of an exercise. This creates systematic overload while managing fatigue. Deload weeks return to 4+ RIR to dissipate accumulated fatigue.',
        },
      ],
    },
  },
  {
    title: 'Adaptive TDEE estimation',
    source: 'Metabolic research',
    terms: [{ term: 'TDEE', fullName: 'total daily energy expenditure' }],
    icon: IconFlame,
    explanation: 'Energy formulas provide a starting estimate. Logging weight and food over time helps refine it.',
    application: 'Look at trends over multiple weeks. Fluid shifts and incomplete food logs can move the estimate even if your energy needs have stayed the same.',
    link: '/dashboard/learn/adaptive-tdee',
    deepDive: {
      title: 'Your personal metabolism decoded',
      sections: [
        {
          heading: 'Why generic formulas fail',
          content: 'Formulas like Mifflin-St Jeor or Harris-Benedict estimate TDEE based on age, weight, height, and activity level. But they can\'t account for individual metabolic variation, NEAT differences, or actual activity levels. Two people with identical stats can have TDEE differences of 500+ calories due to factors these formulas can\'t capture.',
        },
        {
          heading: 'The math behind adaptive TDEE',
          content: 'We use your actual data: calories consumed and weight changes over time. Using least-squares regression, we calculate what your true caloric burn must be to produce the weight changes you\'ve experienced. 1 pound of body weight change ≈ 3,500 calories. With enough data points, we can accurately back-calculate your personal TDEE.',
        },
        {
          heading: 'Data quality matters',
          content: 'Accurate TDEE estimation requires honest, consistent logging. Underreporting calories (even unconsciously) will make your estimated TDEE appear lower than reality. Weight fluctuations from water, sodium, and glycogen can add noise—this is why we need 2-3 weeks of data before estimates stabilize.',
        },
        {
          heading: 'Using your adaptive TDEE',
          content: 'Once calibrated, your adaptive TDEE becomes a powerful tool. For weight loss, create a consistent deficit below it. For muscle gain, a small surplus above it. The system continues learning—if your metabolism adapts (as it does during extended diets), your TDEE estimate adjusts accordingly.',
        },
      ],
    },
  },
  {
    title: 'Daily undulating periodization (DUP)',
    source: 'Greg Nuckols and others',
    icon: IconWaveSine,
    explanation: 'Instead of training heavy for weeks then light for weeks (linear periodization), DUP rotates intensity daily. Monday: strength (4-6 reps). Wednesday: hypertrophy (8-12). Friday: power.',
    application: 'Varying repetitions can help distribute demanding work. It is one option for organizing your week.',
    deepDive: {
      title: 'Why varying your training works',
      sections: [
        {
          heading: 'The problem with linear periodization',
          content: 'Traditional linear periodization dedicates entire training blocks to one quality: hypertrophy phase, then strength phase, then peaking. The problem? You can lose adaptations from previous phases while focusing on new ones. After weeks of low-rep strength work, you may have lost some hypertrophy gains.',
        },
        {
          heading: 'How DUP works',
          content: 'Daily undulating periodization varies training stimulus within each week. You might train heavy (4-6 reps) on Monday, moderate (8-12 reps) on Wednesday, and light/high-rep (12-20 reps) on Friday. This way, you\'re constantly training multiple qualities and maintaining all adaptations simultaneously.',
        },
        {
          heading: 'Research support',
          content: 'Studies consistently show DUP produces equal or superior results to linear periodization for both strength and hypertrophy. The variety may also help with adherence—training feels less monotonous when you\'re not doing the same rep ranges week after week.',
        },
        {
          heading: 'Implementing DUP',
          content: 'A simple approach: Rotate between three rep ranges across your training week. Each workout hits different intensities while still providing sufficient stimulus. Advanced variations include undulating within the workout itself or using different exercises for different rep ranges based on their strength curves.',
        },
      ],
    },
  },
  {
    title: 'Fatigue budget system',
    source: 'Training load research',
    icon: IconBattery2,
    explanation: 'A demanding session can change how ready you feel for the next one. Recovery depends on more than training volume.',
    application: 'Fatigue points are an app planning tool. Compare suggestions with your recent performance and how you feel.',
    deepDive: {
      title: 'Managing fatigue for long-term progress',
      sections: [
        {
          heading: 'Types of training fatigue',
          content: 'Fatigue isn\'t just muscle soreness. Systemic fatigue affects your entire body and CNS—heavy deadlifts don\'t just tire your back, they impact recovery globally. Local fatigue is muscle-specific. Both accumulate and both need to be managed. Ignoring either leads to plateaus, injury, or overtraining.',
        },
        {
          heading: 'The fatigue point system',
          content: 'We assign fatigue costs based on exercise demands. Heavy compounds (squats, deadlifts): 8-12 points—they\'re systemically demanding. Machine compounds (leg press, chest press): 5-7 points. Isolation exercises: 3-5 points. This lets us track your total weekly fatigue load across all training.',
        },
        {
          heading: 'Recognizing fatigue accumulation',
          content: 'Warning signs you\'re exceeding your fatigue budget: declining performance on key lifts, persistent soreness lasting 3+ days, sleep disturbances, decreased motivation, elevated resting heart rate, mood changes. These indicate systemic fatigue that rest days alone won\'t fix.',
        },
        {
          heading: 'Strategic deloading',
          content: 'When fatigue accumulates to threshold levels, a deload week is needed. Cut volume by 50%, maintain intensity, focus on recovery. This allows fatigue to dissipate while maintaining fitness. Most people need to deload every 4-8 weeks depending on training intensity and individual recovery capacity.',
        },
      ],
    },
  },
  {
    title: 'Progressive overload mechanics',
    source: 'Fundamental training principle',
    icon: IconBarbell,
    explanation: 'As training gets easier, you can gradually increase the challenge. Improvements in technique can also make comparisons more meaningful.',
    application: 'Each week, we suggest adding 1-2 reps or 2.5% weight to key lifts. When you hit the top of your rep range with good form, we recommend increasing load.',
    deepDive: {
      title: 'The foundation of all progress',
      sections: [
        {
          heading: 'Why progressive overload is non-negotiable',
          content: 'Your body adapts to stress by getting stronger and building muscle. Once adapted, the same stress no longer triggers adaptation. To continue growing, you must progressively increase demands. This is the single most important training principle—without it, you\'ll plateau regardless of exercise selection or program design.',
        },
        {
          heading: 'Methods of progression',
          content: 'Weight: Adding load to the bar. Reps: Doing more reps at the same weight. Sets: Adding volume. Density: Same work in less time. Technique: Better execution for more effective stimulus. Range of Motion: Deeper stretches or fuller contractions. All are valid forms of overload.',
        },
        {
          heading: 'Double progression method',
          content: 'The most practical approach: Work within a rep range (e.g., 8-12 reps). Start at the bottom of the range with a weight that\'s challenging. Each session, try to add reps. Once you hit the top of the range with good form, increase weight and drop back to the bottom of the range. Repeat.',
        },
        {
          heading: 'Rate of progression',
          content: 'Beginners can add weight weekly. Intermediates might progress every 2-3 weeks. Advanced lifters may take months to add meaningful weight. The key is consistent micro-progression over time. Adding 2.5lbs per month to your bench is still 30lbs per year—significant long-term progress.',
        },
      ],
    },
  },
  {
    title: 'Interpreting FFMI',
    source: 'Body composition research',
    icon: IconRuler,
    explanation: 'Fat-free mass index (FFMI) expresses fat-free mass relative to height. It cannot predict an individual limit on muscle growth.',
    application: 'Compare your own measurements over time using a consistent method.',
    deepDive: {
      title: 'Understanding your muscular potential',
      sections: [
        {
          heading: 'What is FFMI?',
          content: 'Divide fat-free mass in kilograms by height in meters squared. Fat-free mass includes water, bone and other tissues in addition to muscle.',
        },
        {
          heading: 'Limits of population comparisons',
          content: 'Kouri and colleagues reported values in a particular sample of male athletes. A cutoff from that study cannot determine drug use or potential in an individual.',
        },
        {
          heading: 'Calculating your FFMI',
          content: 'You need accurate lean mass data—DEXA scans are ideal. If using body fat estimates: Lean mass = Total weight × (1 - body fat %). Then: FFMI = Lean mass (kg) / Height (m)². Adjusted FFMI adds a height correction: FFMI + 6.1 × (1.8 - height in m).',
        },
        {
          heading: 'Using FFMI for decision making',
          content: 'Compare trends with your training history, preferences and goals. Avoid changing your calorie target on the basis of FFMI alone.',
        },
      ],
    },
  },
  {
    title: 'GLP-1 and muscle preservation',
    source: 'Joint clinical advisory on GLP-1 therapy',
    icon: IconPill,
    explanation: 'Weight loss can include lean tissue. The amount varies, and changes in lean mass include more than muscle.',
    application: 'The calculator can adjust its estimate for medication use. Review nutrition and activity targets with your clinician or dietitian.',
    deepDive: {
      title: 'Protecting muscle on GLP-1 medications',
      sections: [
        {
          heading: 'The muscle loss problem',
          content: 'Reduced appetite can make it difficult to meet nutritional needs. Tell your care team if you are struggling to eat or drink enough.',
        },
        {
          heading: 'When to check in',
          content: 'Your prescriber can review appetite, side effects, weight trends and other health conditions together. Do not change a medication based on this app.',
        },
        {
          heading: 'Topics for a care visit',
          content: 'The joint clinical advisory discusses nutrient intake, hydration and resistance exercise. A clinician can tailor these to your circumstances.',
        },
        {
          heading: 'Realistic expectations',
          content: 'Track changes in daily function and strength as well as weight. Discuss unexpected changes with your care team.',
        },
      ],
    },
  },
];

const quickStats = [
  { value: '12+', label: 'Research principles' },
  { value: '300K+', label: 'Foods in the database' },
  { value: '500+', label: 'Exercises' },
  { value: 'AI', label: 'Coaching notes' },
];

const researchers = [
  { name: 'Dr. Mike Israetel', topic: 'Volume, SFR, RP system' },
  { name: 'Dr. Brad Schoenfeld', topic: 'Hypertrophy mechanisms' },
  { name: 'Greg Nuckols', topic: 'Periodization research' },
  { name: 'Dr. Eric Helms', topic: 'Natural bodybuilding' },
];

export default function SciencePage() {
  useDocumentTitle('Training science');
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  const toggleExpanded = (title: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(title)) {
        next.delete(title);
      } else {
        next.add(title);
      }
      return next;
    });
  };

  return (
    <ArticlePage>
      <ArticleHeader
        backHref=""
        title="The science behind HyperTrack"
        subtitle="See how training research informs the app and where HyperTrack uses estimates."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {quickStats.map((stat) => (
          <ContentCard key={stat.label} className="text-center">
            <p className="text-title text-ink">{stat.value}</p>
            <p className="text-caption text-ink-3">{stat.label}</p>
          </ContentCard>
        ))}
      </div>

      <ArticleSection title="Core principles">
        <div className="space-y-3">
          {scienceConcepts.map((concept) => {
            const isExpanded = expandedItems.has(concept.title);
            return (
              <ContentCard key={concept.title} className="overflow-hidden">
                <div className="flex items-start gap-3">
                  <IconBadge icon={concept.icon} />
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="space-y-1">
                      <p className="text-caption text-action">{concept.source}</p>
                      <h3 className="text-headline text-ink">{concept.title}</h3>
                    </div>
                    <p className="text-body text-ink-2">{concept.explanation}</p>

                    {concept.terms && (
                      <div className="space-y-1">
                        {concept.terms.map((t) => (
                          <TermNote key={t.term} term={t.term} fullName={t.fullName} />
                        ))}
                      </div>
                    )}

                    <div className="rounded-xl bg-fill p-3">
                      <p className="text-subhead text-ink-2">
                        <span className="font-semibold text-action">In HyperTrack: </span>
                        {concept.application}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleExpanded(concept.title)}
                      aria-expanded={isExpanded}
                      className="-ml-1 inline-flex min-h-[44px] items-center gap-1 text-subhead font-medium text-action"
                    >
                      <IconChevronDown
                        size={18}
                        aria-hidden="true"
                        className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                      />
                      {isExpanded ? 'Hide deep dive' : 'Read deep dive'}
                    </button>

                    {isExpanded && (
                      <div className="animate-slide-down space-y-3">
                        <div className="space-y-3 rounded-xl bg-fill p-3">
                          <h4 className="text-headline text-ink">{concept.deepDive.title}</h4>
                          {concept.deepDive.sections.map((section) => (
                            <div key={section.heading} className="space-y-1">
                              <h5 className="text-subhead font-semibold text-ink">{section.heading}</h5>
                              <p className="text-subhead text-ink-2">{section.content}</p>
                            </div>
                          ))}
                        </div>

                        {concept.link && (
                          <Link href={concept.link} className="inline-flex items-center gap-1 text-subhead font-medium text-action">
                            Read the full article
                            <IconChevronRight size={16} aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </ContentCard>
            );
          })}
        </div>
      </ArticleSection>

      <ArticleSection title="Standing on the shoulders of giants">
        <ContentCard className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {researchers.map((r) => (
            <div key={r.name}>
              <p className="text-body font-medium text-ink">{r.name}</p>
              <p className="text-caption text-ink-3">{r.topic}</p>
            </div>
          ))}
        </ContentCard>
      </ArticleSection>

      <ArticleSection title="Deep dive articles">
        <p className="text-body text-ink-2">Want the science in more detail? These articles go further.</p>
        <ListGroup>
          <ListRow
            href="/dashboard/learn/adaptive-tdee"
            icon={<IconFlame size={18} />}
            title="Adaptive TDEE estimation"
            subtitle="How we work out your personal metabolism"
          />
          <ListRow
            href="/dashboard/learn/injury-prevention"
            icon={<IconShieldCheck size={18} />}
            title="Smart injury prevention"
            subtitle="How we keep you safe with biomechanics"
          />
          <ListRow href="/dashboard/learn" icon={<IconListDetails size={18} />} title="View all articles" />
        </ListGroup>
      </ArticleSection>

      <ContentCard className="space-y-3 text-center">
        <h2 className="text-headline text-ink">Ready to apply the science?</h2>
        <p className="text-body text-ink-2">
          Stop guessing. Let evidence-based algorithms guide your training and nutrition.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link
            href="/dashboard/mesocycle/new"
            className="inline-flex min-h-[44px] items-center justify-center rounded-button bg-action px-5 text-body font-semibold text-on-action"
          >
            Create training block
          </Link>
          <Link
            href="/dashboard/nutrition"
            className="inline-flex min-h-[44px] items-center justify-center rounded-button bg-fill px-5 text-body font-semibold text-ink"
          >
            Set up nutrition
          </Link>
          <Link
            href="/dashboard/learn"
            className="inline-flex min-h-[44px] items-center justify-center rounded-button bg-fill px-5 text-body font-semibold text-ink"
          >
            Learn more
          </Link>
        </div>
      </ContentCard>
    </ArticlePage>
  );
}
