globalThis.fetch = async (input, options = {}) => {
  const url = new URL(String(input));
  if (url.hostname !== "api.estela.example" || url.protocol !== "https:") {
    throw new Error("The local adapter smoke test blocks external network access.");
  }
  return new Response(JSON.stringify({ title: "Cloud Run fixture movie" }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
};
