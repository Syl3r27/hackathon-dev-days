import { GoogleGenAI } from '@google/genai';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const RAW_THINKING_LEVEL = process.env.GEMINI_THINKING_LEVEL || (MODEL.startsWith('gemini-4') ? 'low' : 'minimal');
// Gemini 4 models reject 'minimal'; clamp safely to 'low' if switched via env.
const THINKING_LEVEL = MODEL.startsWith('gemini-4') && RAW_THINKING_LEVEL === 'minimal' ? 'low' : RAW_THINKING_LEVEL;

let cachedClient = null;
let warnedMissingKey = false;

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    if (!warnedMissingKey) {
      warnedMissingKey = true;
      console.warn('[Gemini] GEMINI_API_KEY not set — returning fallback responses.');
    }
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

// ── Structured Output Schemas ──────────────────────────────────────────────────
const VISION_SCHEMA = {
  type: 'object',
  properties: {
    objectType: { type: 'string' },
    brand: { type: ['string', 'null'] },
    condition: { type: 'string', enum: ['good', 'fair', 'poor', 'broken'] },
    damageDetails: { type: 'array', items: { type: 'string' } },
    repairability: { type: 'string', enum: ['easy', 'moderate', 'difficult', 'not-recommended'] },
    summary: { type: 'string' }
  },
  required: ['objectType', 'brand', 'condition', 'damageDetails', 'repairability', 'summary']
};

const DECISIONS_SCHEMA = {
  type: 'object',
  properties: {
    diagnosis: {
      type: 'object',
      properties: {
        primaryIssue: { type: 'string' },
        likelyCause: { type: 'string' },
        severity: { type: 'string', enum: ['minor', 'moderate', 'severe'] },
        confidence: { type: 'number' }
      },
      required: ['primaryIssue', 'likelyCause', 'severity', 'confidence']
    },
    clarifyingQuestions: { type: 'array', items: { type: 'string' } },
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          action: { type: 'string' },
          description: { type: 'string' },
          estimatedCost: {
            type: 'object',
            properties: {
              min: { type: 'number' },
              max: { type: 'number' },
              currency: { type: 'string' }
            },
            required: ['min', 'max', 'currency']
          },
          timeRequired: { type: 'string' },
          difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
          environmentalImpact: {
            type: 'object',
            properties: {
              score: { type: 'number' },
              label: { type: 'string' },
              kgCO2Saved: { type: 'number' }
            },
            required: ['score', 'label', 'kgCO2Saved']
          },
          repairSteps: { type: 'array', items: { type: 'string' } },
          toolsNeeded: { type: 'array', items: { type: 'string' } },
          recommended: { type: 'boolean' }
        },
        required: [
          'action', 'description', 'estimatedCost', 'timeRequired',
          'difficulty', 'environmentalImpact', 'repairSteps', 'toolsNeeded', 'recommended'
        ]
      }
    },
    recommendation: { type: 'string' },
    recommendationReason: { type: 'string' },
    sustainabilityInsight: { type: 'string' },
    impactMetrics: {
      type: 'object',
      properties: {
        moneySaved: { type: 'number' },
        ewasteReduced: { type: 'string' },
        co2Avoided: { type: 'number' },
        landfillDiverted: { type: 'string' }
      },
      required: ['moneySaved', 'ewasteReduced', 'co2Avoided', 'landfillDiverted']
    }
  },
  required: [
    'diagnosis', 'clarifyingQuestions', 'options', 'recommendation',
    'recommendationReason', 'sustainabilityInsight', 'impactMetrics'
  ]
};

const STEP_SCHEMA = {
  type: 'object',
  properties: {
    stepTitle: { type: 'string' },
    detailedInstructions: { type: 'string' },
    warnings: { type: 'array', items: { type: 'string' } },
    tips: { type: 'array', items: { type: 'string' } },
    estimatedTime: { type: 'string' },
    nextStepHint: { type: 'string' }
  },
  required: ['stepTitle', 'detailedInstructions', 'warnings', 'tips', 'estimatedTime', 'nextStepHint']
};

// ── Prompts ────────────────────────────────────────────────────────────────────
const VISION_PROMPT = `You are a visual analyst for a sustainability repair app.
Analyze this household item image. Provide objectType, brand (or null if unknown), condition, damageDetails, repairability, and a concise 2-sentence plain English summary.`;

function buildReasoningPrompt(visualAnalysis, conversationHistory, userMessage) {
  const historyText = (conversationHistory || [])
    .slice(-4)
    .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  return `You are ReLife AI, a sustainability repair expert. Prioritise sustainability over replacement.

VISUAL ANALYSIS:
${JSON.stringify(visualAnalysis)}

CONVERSATION:
${historyText || 'First interaction.'}

USER: "${userMessage}"

Provide a diagnosis, any clarifyingQuestions, 5 sustainability options ("Repair", "Replace Component", "Resell for Parts", "Donate", "Recycle") with INR cost estimates, environmentalImpact scores (1-10), repairSteps, toolsNeeded, your recommended option, recommendationReason, sustainabilityInsight, and impactMetrics.`;
}

function buildStepPrompt(option, step, itemDescription) {
  return `You are guiding a user step-by-step through: ${option.action} of ${itemDescription}.
Current step to explain in detail: "${step}"

Provide a short stepTitle, 3-4 sentences of clear, friendly, voice-readable detailedInstructions, safety warnings, 2 practical tips, estimatedTime, and a brief nextStepHint.`;
}

// ── Helpers ────────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function extractOutputText(interaction) {
  if (interaction?.output_text) return interaction.output_text;
  const parts = (interaction?.steps || [])
    .filter(step => step.type === 'model_output')
    .flatMap(step => step.content || [])
    .filter(part => part.type === 'text' && part.text)
    .map(part => part.text);
  return parts.join('');
}

/**
 * Calls the Gemini Interactions API with structured output and up to `maxRetries`
 * automatic retries on 429 rate-limit responses.
 */
async function generateStructuredInteraction(input, schema, fallback, errorContext, maxRetries = 2) {
  const client = getClient();
  if (!client) return fallback;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const interaction = await client.interactions.create({
        model: MODEL,
        input,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema
        },
        generation_config: {
          thinking_level: THINKING_LEVEL
        }
      });

      const text = extractOutputText(interaction);
      if (text) {
        try {
          return JSON.parse(text);
        } catch {
          const m = text.match(/\{[\s\S]*\}/);
          if (m) return JSON.parse(m[0]);
        }
      }
      console.warn(`[Gemini] ${errorContext}: no JSON in interaction response, using fallback.`);
      return fallback;
    } catch (err) {
      const is429 = err.message?.includes('429') || err.status === 429;
      if (is429 && attempt < maxRetries) {
        const retryMatch = err.message?.match(/(\d+(?:\.\d+)?)s/);
        const waitMs = retryMatch ? Math.min(parseFloat(retryMatch[1]) * 1000, 10000) : (attempt + 1) * 3000;
        console.warn(`[Gemini] ${errorContext}: rate-limited. Retrying in ${Math.round(waitMs / 1000)}s (attempt ${attempt + 1}/${maxRetries})...`);
        await sleep(waitMs);
        continue;
      }
      if (is429) {
        console.warn(`[Gemini] ${errorContext}: quota exceeded — returning fallback. Switch to a paid plan or wait for quota reset.`);
      } else {
        console.error(`[Gemini] ${errorContext}:`, err.message);
      }
      return fallback;
    }
  }
  return fallback;
}

export async function analyzeImageWithGemini(base64Image, mimeType = 'image/jpeg') {
  const fallback = { objectType: 'Item', condition: 'unknown', components: [], damageDetails: [], repairability: 'unknown', summary: 'Could not analyze image due to a temporary API disruption. Proceeding with basic profile.' };
  return generateStructuredInteraction(
    [
      { type: 'text', text: VISION_PROMPT },
      { type: 'image', data: base64Image, mime_type: mimeType }
    ],
    VISION_SCHEMA,
    fallback,
    'Analyze Image'
  );
}

export async function generateDecisionsWithGemini(visualAnalysis, conversationHistory, userMessage) {
  return generateStructuredInteraction(
    buildReasoningPrompt(visualAnalysis, conversationHistory, userMessage),
    DECISIONS_SCHEMA,
    buildFallbackDecisions(),
    'Decisions'
  );
}

export async function generateRepairStepDetail(option, step, itemDescription) {
  const fallback = { stepTitle: step, detailedInstructions: 'Follow the standard procedure carefully.', warnings: [], tips: ['Proceed cautiously.', 'Consult the manual if stuck.'], estimatedTime: 'A few minutes', nextStepHint: '' };
  return generateStructuredInteraction(
    buildStepPrompt(option, step, itemDescription),
    STEP_SCHEMA,
    fallback,
    'Repair Step'
  );
}

function buildFallbackDecisions() {
  return {
    diagnosis: { primaryIssue: 'Needs inspection', likelyCause: 'Unknown', severity: 'moderate', confidence: 0.5 },
    clarifyingQuestions: ['Can you describe what is broken or not working?'],
    options: [
      { action: 'Repair', description: 'Attempt to repair the item', estimatedCost: { min: 800, max: 4000, currency: 'INR' }, timeRequired: '1-2 hours', difficulty: 'intermediate', environmentalImpact: { score: 9, label: 'Excellent', kgCO2Saved: 5 }, repairSteps: ['Diagnose the issue', 'Source replacement parts', 'Perform repair', 'Test the item'], toolsNeeded: ['Screwdriver', 'Multimeter'], recommended: true },
      { action: 'Replace Component', description: 'Replace only the broken part', estimatedCost: { min: 1600, max: 6400, currency: 'INR' }, timeRequired: '2-3 hours', difficulty: 'intermediate', environmentalImpact: { score: 8, label: 'Good', kgCO2Saved: 4 }, repairSteps: ['Identify faulty component', 'Order replacement', 'Swap component'], toolsNeeded: ['Screwdriver'], recommended: false },
      { action: 'Resell for Parts', description: 'Sell functional parts online', estimatedCost: { min: 0, max: 0, currency: 'INR' }, timeRequired: '1 hour', difficulty: 'beginner', environmentalImpact: { score: 7, label: 'Good', kgCO2Saved: 3 }, repairSteps: ['Disassemble item', 'Test each part', 'List on marketplace'], toolsNeeded: [], recommended: false },
      { action: 'Donate', description: 'Donate to a repair café or charity', estimatedCost: { min: 0, max: 0, currency: 'INR' }, timeRequired: '30 min', difficulty: 'beginner', environmentalImpact: { score: 6, label: 'Fair', kgCO2Saved: 2 }, repairSteps: ['Find local repair café', 'Drop off item'], toolsNeeded: [], recommended: false },
      { action: 'Recycle', description: 'Take to an e-waste recycling centre', estimatedCost: { min: 0, max: 800, currency: 'INR' }, timeRequired: '1 hour', difficulty: 'beginner', environmentalImpact: { score: 5, label: 'Fair', kgCO2Saved: 1 }, repairSteps: ['Find local e-waste facility', 'Drop off item'], toolsNeeded: [], recommended: false }
    ],
    recommendation: 'Repair',
    recommendationReason: 'Repairing is almost always the most sustainable and cost-effective choice.',
    sustainabilityInsight: 'By repairing instead of replacing, you keep materials in use and reduce demand for new manufacturing.',
    impactMetrics: { moneySaved: 6400, ewasteReduced: '1 kg', co2Avoided: 5, landfillDiverted: '0.8 kg' }
  };
}
