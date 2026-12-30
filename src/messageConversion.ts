import * as vscode from 'vscode';
import { OpenAIContentPart, OpenAIMessage, OpenAITool, OpenAIToolCall } from './types';

/**
 * Chat Completions `tool` messages only take text, and gateways/providers drop or reject images in
 * them. Images returned by tools are therefore sent in a user message instead, placed after the whole
 * run of tool results because nothing may come between an assistant's tool calls and their results.
 *
 * With `imageInput` false, tool images are only named in the result text: a text-only model would
 * reject the request, and with it every later turn of the conversation.
 */
export function toOpenAIMessages(
	messages: readonly vscode.LanguageModelChatRequestMessage[],
	imageInput = true
): OpenAIMessage[] {
	const result: OpenAIMessage[] = [];
	let toolImages: OpenAIContentPart[] = [];

	const flushToolImages = () => {
		if (toolImages.length > 0) {
			result.push({ role: 'user', content: toolImages });
			toolImages = [];
		}
	};

	for (const message of messages) {
		if (message.role === vscode.LanguageModelChatMessageRole.Assistant) {
			flushToolImages();
			result.push(convertAssistantMessage(message));
			continue;
		}

		for (const part of message.content) {
			if (part instanceof vscode.LanguageModelToolResultPart) {
				const converted = convertToolResult(part, imageInput);
				result.push(converted.message);
				toolImages.push(...converted.images);
			}
		}

		const userMessage = convertUserMessage(message);
		if (userMessage) {
			flushToolImages();
			result.push(userMessage);
		}
	}
	flushToolImages();
	return result;
}

export function toOpenAITools(tools?: readonly vscode.LanguageModelChatTool[]): OpenAITool[] | undefined {
	if (!tools || tools.length === 0) {
		return undefined;
	}
	return tools.map((tool) => ({
		type: 'function',
		function: {
			name: tool.name,
			description: tool.description,
			parameters: tool.inputSchema
		}
	}));
}

export function toolModeToChoice(mode: vscode.LanguageModelChatToolMode): 'auto' | 'required' {
	return mode === vscode.LanguageModelChatToolMode.Required ? 'required' : 'auto';
}

function convertAssistantMessage(message: vscode.LanguageModelChatRequestMessage): OpenAIMessage {
	const textParts: string[] = [];
	const toolCalls: OpenAIToolCall[] = [];

	for (const part of message.content) {
		if (part instanceof vscode.LanguageModelTextPart) {
			textParts.push(part.value);
		} else if (part instanceof vscode.LanguageModelToolCallPart) {
			toolCalls.push({
				id: part.callId,
				type: 'function',
				function: { name: part.name, arguments: JSON.stringify(part.input ?? {}) }
			});
		}
	}

	const openAiMessage: OpenAIMessage = {
		role: 'assistant',
		content: textParts.length > 0 ? textParts.join('') : null
	};
	if (toolCalls.length > 0) {
		openAiMessage.tool_calls = toolCalls;
	}
	return openAiMessage;
}

/** Converts everything but tool results, which become messages of their own. */
function convertUserMessage(message: vscode.LanguageModelChatRequestMessage): OpenAIMessage | undefined {
	const contentParts: OpenAIContentPart[] = [];

	for (const part of message.content) {
		if (part instanceof vscode.LanguageModelTextPart) {
			contentParts.push({ type: 'text', text: part.value });
		} else if (isImagePart(part)) {
			contentParts.push(toImageContentPart(part));
		}
	}

	if (contentParts.length === 0) {
		return undefined;
	}
	const onlyText = contentParts.length === 1 && contentParts[0].type === 'text';
	return {
		role: 'user',
		content: onlyText ? (contentParts[0] as { type: 'text'; text: string }).text : contentParts,
		name: message.name
	};
}

function convertToolResult(
	result: vscode.LanguageModelToolResultPart,
	imageInput: boolean
): { message: OpenAIMessage; images: OpenAIContentPart[] } {
	const texts: string[] = [];
	const images: OpenAIContentPart[] = [];

	for (const part of result.content) {
		if (part instanceof vscode.LanguageModelTextPart) {
			texts.push(part.value);
		} else if (isImagePart(part)) {
			if (imageInput) {
				texts.push(`[${part.mimeType} returned by the tool, attached in the next user message]`);
				images.push(toImageContentPart(part));
			} else {
				texts.push(`[${part.mimeType} returned by the tool, not shown: this model does not accept image input]`);
			}
		} else if (part instanceof vscode.LanguageModelDataPart && isTextMimeType(part.mimeType)) {
			texts.push(Buffer.from(part.data).toString('utf8'));
		}
		// Other data parts are skipped: Copilot uses them for internal markers such as `cache_control`.
	}

	if (images.length > 0) {
		images.unshift({ type: 'text', text: `Image output of tool call ${result.callId}:` });
	}
	return {
		message: { role: 'tool', tool_call_id: result.callId, content: texts.join('\n') },
		images
	};
}

function isImagePart(part: unknown): part is vscode.LanguageModelDataPart {
	return part instanceof vscode.LanguageModelDataPart && part.mimeType.startsWith('image/');
}

function isTextMimeType(mimeType: string): boolean {
	return mimeType.startsWith('text/') || mimeType === 'application/json';
}

function toImageContentPart(part: vscode.LanguageModelDataPart): OpenAIContentPart {
	return {
		type: 'image_url',
		image_url: { url: `data:${part.mimeType};base64,${Buffer.from(part.data).toString('base64')}` }
	};
}

export function extractPlainText(message: vscode.LanguageModelChatRequestMessage): string {
	return message.content
		.map((part) => (part instanceof vscode.LanguageModelTextPart ? part.value : ''))
		.join('');
}
