import next from "eslint-config-next/core-web-vitals"

export default [
    ...next,
    { ignores: ["app/_ai/**"] },
    { rules: { "no-unused-vars": "error" } },
]
