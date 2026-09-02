"use client"

import PageWrapper from "../PageWrapper";
import PageHeader from "../PageHeader";

export default function AboutPage() {
    return (
        <PageWrapper currType={"about"}>
            <PageHeader title="About Smoke Aware" />
            <div className="card flex flex-1 items-center justify-center">
                <div className="card-body flex max-w-2xl flex-col gap-5 py-10 text-center">
                    <p className="text-lg font-semibold text-slate-100">
                        This app was made by Alexander Xu. Email me at{" "}
                        <a href="mailto:xualex008@gmail.com" className="text-sky-400 underline">xualex008@gmail.com</a>.
                    </p>
                    <p className="font-medium leading-relaxed text-slate-300">
                        Smoke Aware’s purpose is to make data on pollution and wildfire smoke more accessible and understandable to a wider audience through a user-friendly web app and tools like artificial intelligence.
                        This matters because research has shown that wildfires today have been directly exacerbated by climate change. Millions of people are affected annually by harmful smoke inhalation.
                        Smoke Aware aims to help raise public awareness about these issues to help keep people safe and track important climate trends.
                    </p>
                    <p className="text-sm font-medium text-slate-400">
                        This app uses APIs from Google Maps and OpenAI.
                    </p>
                </div>
            </div>
        </PageWrapper>
    )
}
