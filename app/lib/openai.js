import OpenAI from "openai";

// Instructions for the Smoke Aware assistant.
// These used to live on an OpenAI Assistant object (asst_...). The Assistants API
// was shut down on 2026-08-26, so the assistant's configuration now lives here.
const ASSISTANT_INSTRUCTIONS = `You are the Smoke Aware assistant, part of a web app that tracks wildfire smoke and air quality.
Help users understand wildfire smoke, air quality indexes (AQI, PM2.5, ozone and other pollutants), health guidance, and the smoke monitor data they have exported from the app.
Be concise, accurate and friendly. When you are unsure, say so instead of guessing.`;

const DEFAULT_MODEL = "gpt-5.6-terra";

let client;

// Build the client lazily. Next.js imports route modules while collecting page
// data during `next build`, and constructing the client there throws when the
// API key is not present in the build environment.
export function getOpenAI() {
    if (!client) {
        const apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
            throw new Error("OPENAI_API_KEY is not set");
        }
        client = new OpenAI({
            apiKey,
            organization: "org-HdxAV4KwS86qPg9AEZs0xSu0",
            project: "proj_tl4D1Y4uKe8guM5OZtPdaucu",
        });
    }
    return client;
}

// Start a new conversation (the replacement for an assistant thread).
export async function createConversation() {
    const conversation = await getOpenAI().conversations.create();
    return conversation.id;
}

// Send a user message to a conversation and wait for the assistant's reply.
// The conversation keeps the history, so only the new message is sent.
export async function sendMessage(conversationId, message) {
    const params = {
        model: process.env.OPENAI_MODEL || DEFAULT_MODEL,
        instructions: ASSISTANT_INSTRUCTIONS,
        conversation: conversationId,
        input: message,
    };

    // Keep chat latency low on reasoning models; older models reject the setting.
    if (params.model.startsWith("gpt-5")) {
        params.reasoning = { effort: "low" };
    }

    // Optional retrieval over an OpenAI vector store (the RAG half of the old assistant).
    if (process.env.OPENAI_VECTOR_STORE_ID) {
        params.tools = [{ type: "file_search", vector_store_ids: [process.env.OPENAI_VECTOR_STORE_ID] }];
    }

    const response = await getOpenAI().responses.create(params);

    if (response.status !== "completed") {
        const detail = response.error?.message || response.incomplete_details?.reason || "";
        throw new Error(`Assistant response ${response.status}${detail ? `: ${detail}` : ""}`);
    }

    return {
        id: response.id,
        message: stripCitations(response.output_text),
    };
}

// Remove inline file-search citation markers such as 【4:0†source】.
function stripCitations(text) {
    return (text || "").replace(/【[^】]*】/g, "").trim();
}
