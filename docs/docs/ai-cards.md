# AI card generation

Run **Flashcard Studio: Generate cards with AI** from the command palette or an editor context menu. You can generate from a note or selection, choose up to 50 cards, select basic, reversed, cloze, and multiple-choice formats, give extra instructions, then add them to the current note, a `Flashcards` section, or a new neighbouring note. A new note links back to its source in a `source` property, so the source note's backlinks list it.

The preview lets you edit or untick cards before adding them, then choose **Add**. Flashcard Studio writes the cards in your notes' own syntax and reads each one back with its own parser before adding it. A card that would not read back as itself, for example one with `::` in its question, is shown unticked with the reason, until you edit it. A note without a flashcards tag gets one.

Configure the provider in **Settings → AI cards**:

- **Anthropic** is the default provider and model is `claude-sonnet-5-5`.
- **OpenAI** accepts an exact model name.
- **Gemini** uses Google's Gemini API with a Google AI Studio key and an exact model name, such as `gemini-3.8-flash`.
- **DeepSeek**, **Mistral**, **xAI (Grok)** and **OpenRouter** need only their own key and a model name, such as `deepseek-flash`, `mistral-small-latest`, `grok-4.7` or `openai/gpt-5.2`. OpenRouter reaches many providers' models with one key.
- **Compatible server** accepts an OpenAI-compatible URL, such as `http://localhost:11434/v1` for Ollama.

Select or create an API key in Obsidian's secret storage. The key is not kept in the plugin settings file. A local server usually needs no key. This needs Obsidian 1.13.1 or later. When you run generation, the selected note or selection and your instructions go to the configured provider. If you enable **Check meaning with AI** under the typed-answer settings, revealing a non-matching, non-empty typed answer on a basic or reversed text card also sends the question, expected answer and typed answer to that provider. This optional check needs AI set up, is off by default, and never submits a rating. In an exam set up with **AI checks typed answers**, the same three are sent for each typed answer that does not match exactly, when you submit.

Many local servers cut a long note short without saying so (Ollama's default context is 4096 tokens), so raise the context length there when you generate from long notes.

If the provider, model or server address changes while a generate dialog is open, the dialog refuses to send and asks you to check the destination, so text never goes to a provider you did not see.

![AI card preview](../media/screenshots/ai-preview-light-desktop.png)
