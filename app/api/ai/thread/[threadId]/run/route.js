import { sendMessage } from "@/app/lib/openai"

export const dynamic = "force-dynamic"
// Waiting for the model can exceed the default serverless function timeout.
export const maxDuration = 60

export async function POST(req, { params }) {
    const conversationId = params.threadId

    const body = await req.json().catch(() => null)
    const message = typeof body?.message === "string" ? body.message.trim() : ""
    if (!message) {
        return Response.json({ error: "message is required" }, { status: 400 })
    }

    try {
        const response = await sendMessage(conversationId, message)
        return Response.json({ runId: response.id, response })
    } catch (err) {
        console.error("run failed", err)
        return Response.json({ error: "The assistant could not answer. Please try again." }, { status: 500 })
    }
}
