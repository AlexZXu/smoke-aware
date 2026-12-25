import { createConversation } from "@/app/lib/openai"

// This handler reads nothing from the request, so without this Next.js treats it
// as static and runs it during `next build`, calling OpenAI at build time.
export const dynamic = "force-dynamic"

export async function GET() {
    try {
        const streamId = await createConversation()
        return Response.json({ streamId })
    } catch (err) {
        console.error("create-thread failed", err)
        return Response.json({ error: "Could not start an assistant conversation" }, { status: 500 })
    }
}
