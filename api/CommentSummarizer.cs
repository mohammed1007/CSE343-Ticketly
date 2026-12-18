// AI feature: summarize an event's comments with a small local model.
// The model is served on CPU by llama.cpp's server (see compose.yml), which exposes
// an OpenAI-compatible /v1/chat/completions endpoint. We call it with a plain HttpClient.
public class CommentSummarizer(IConfiguration config)
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMinutes(2) };

    public async Task<string> Summarize(IEnumerable<string> comments)
    {
        var request = new
        {
            messages = new[]
            {
                new { role = "system", content = "You summarize event reviews. Write 2-3 sentences: the overall sentiment, then the main positives, then the main complaints." },
                new { role = "user", content = "Reviews:\n" + string.Join("\n", comments.Select((c, i) => $"{i + 1}. {c}")) },
            },
            temperature = 0.2,
            max_tokens = 200,
        };

        try
        {
            var url = (config["LLM_URL"] ?? "http://localhost:8081") + "/v1/chat/completions";
            var response = await Http.PostAsJsonAsync(url, request);
            response.EnsureSuccessStatusCode();
            var body = await response.Content.ReadFromJsonAsync<ChatResponse>();
            return body!.Choices[0].Message.Content.Trim();
        }
        catch (Exception)
        {
            return "The AI summary is unavailable right now (is the local model running?).";
        }
    }

    record ChatResponse(List<Choice> Choices);
    record Choice(ChatMessage Message);
    record ChatMessage(string Content);
}
