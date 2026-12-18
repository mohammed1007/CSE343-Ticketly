// AI feature: summarize an event's comments with a small local model.
// The model is served on CPU by llama.cpp's server (see compose.yml), which exposes
// an OpenAI-compatible /v1/chat/completions endpoint. We call it with a plain HttpClient.
public class CommentSummarizer(IConfiguration config)
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMinutes(2) };

    public async Task<string> Summarize(IEnumerable<string> comments)
    {
        // Reserve context for the instructions and generated response, even for multilingual text.
        var reviews = new System.Text.StringBuilder();
        foreach (var comment in comments)
        {
            if (System.Text.Encoding.UTF8.GetByteCount(reviews.ToString()) >= 2400) break;
            reviews.AppendLine(comment.Length > 200 ? comment[..200] : comment);
        }
        var request = new
        {
            messages = new[]
            {
                new { role = "system", content = "You summarize event reviews. Write 2-3 sentences: the overall sentiment, then the main positives, then the main complaints." },
                new { role = "user", content = "Reviews:\n" + reviews.ToString() },
            },
            temperature = 0.2,
            max_tokens = 200,
        };

        try
        {
            var url = (config["LLM_URL"] ?? "http://localhost:8081") + "/v1/chat/completions";
            using var response = await Http.PostAsJsonAsync(url, request);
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
