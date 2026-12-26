// Answers for the search API, so that the tests need no key and no network
globalThis.fetch = async (url) => {
  const params = new URL(url).searchParams;
  if (params.get("q").startsWith("fail")) {
    const error = { code: 400, message: `Bad request: ${url}` };
    return Response.json({ error }, { status: 400 });
  }
  const item =
    params.get("searchType") === "image"
      ? { title: "Picture", link: "https://img.example/a.png", image: { contextLink: "https://page.example/" } }
      : { title: "Result", link: "http://localhost:9/private", snippet: "snippet" };
  return Response.json({ items: [item] });
};
