import createMarkdownParser, { type MarkdownIt, type StateInline, type Token } from 'markdown-it';
import { USERNAME_SOURCE } from '#lib/contracts/UserProfileContract.ts';

export type MarkdownLink = { address: string; text: string | null };

/** Rendered HTML and the bare link addresses left out of it, in reading order. */
export interface RenderedMarkdown {
	html: string;
	removedLinkAddresses: string[];
}

/** Rendered HTML, the links found in the body, and the bare addresses replaced by previews. */
export interface RenderedMarkdownWithLinks extends RenderedMarkdown {
	links: MarkdownLink[];
}

/**
 * Turns user-written Markdown into safe HTML, the same way during server rendering and in the
 * browser. Raw HTML is shown as text, links are limited to web, email, and same-site addresses,
 * and images show only their description, because attachments are displayed separately.
 */
export class MarkdownRenderer {
	private static readonly ALLOWED_LINK_PATTERN = /^(?:https?:|mailto:|\/(?!\/))/i;
	private static readonly SKIPPED_PLAIN_TEXT_BLOCKS = new Set(['fence', 'code_block']);
	/**
	 * `@` and a username, not inside a word, an email address, or a path. Usernames are stored
	 * lowercase, so a match is lowercased before it's compared.
	 */
	private static readonly MENTION_PATTERN = new RegExp(
		`@(${USERNAME_SOURCE})(?![\\p{L}\\p{M}\\p{N}_@])`,
		'uy'
	);
	/**
	 * A mention can't follow these, so a word, an email address, or a path isn't one. Quotes, `*`,
	 * `~`, and backticks are left out: they're allowed in email addresses but mostly mark up text.
	 */
	private static readonly ATTACHED_CHARACTER_PATTERN = /[\p{L}\p{M}\p{N}!#$%&+/=?^_{|}.@-]/u;
	private static readonly parser = MarkdownRenderer.createParser();

	/**
	 * `topHeadingLevel` is the level a body's `#` becomes, one below the heading the body sits under,
	 * so user headings never compete with the page's own. Only `mentionedUsernames`, the mentions the
	 * server confirmed, become profile links; any other `@name` stays text.
	 */
	static toHtml(
		markdown: string,
		topHeadingLevel: 2 | 3,
		mentionedUsernames: readonly string[] = []
	): string {
		return MarkdownRenderer.render(markdown, topHeadingLevel, mentionedUsernames, new Set()).html;
	}

	/**
	 * Like `toHtml`, but a bare link to one of `replaceableLinkAddresses` is left out when it's alone
	 * on its line in a top-level paragraph, for a preview shown instead.
	 */
	static render(
		markdown: string,
		topHeadingLevel: 2 | 3,
		mentionedUsernames: readonly string[],
		replaceableLinkAddresses: ReadonlySet<string>
	): RenderedMarkdown {
		const removedLinkAddresses: string[] = [];
		const html = MarkdownRenderer.parser.render(markdown, {
			topHeadingLevel,
			mentionedUsernames: new Set(mentionedUsernames),
			replaceableLinkAddresses,
			removedLinkAddresses
		});
		return { html, removedLinkAddresses };
	}

	/**
	 * The distinct usernames `@`-mentioned in ordinary text, lowercased, in reading order. Code,
	 * link text, image descriptions, and an escaped `\@` don't count.
	 */
	static toMentionedUsernames(markdown: string): string[] {
		const usernames = new Set<string>();
		for (const blockToken of MarkdownRenderer.parser.parse(markdown, {})) {
			for (const token of blockToken.children ?? []) {
				if (token.type === 'mention') usernames.add(MarkdownRenderer.mentionedUsername(token));
			}
		}
		return [...usernames];
	}

	/** The readable text of `markdown`, without formatting, link addresses, or code blocks. */
	static toPlainText(markdown: string): string {
		return MarkdownRenderer.parser
			.parse(markdown, {})
			.filter((token) => !MarkdownRenderer.SKIPPED_PLAIN_TEXT_BLOCKS.has(token.type))
			.map((token) => MarkdownRenderer.inlineText(token.children ?? []))
			.join(' ')
			.replace(/\s+/g, ' ')
			.trim();
	}

	/**
	 * The prose the word filter reads, as separate runs of text: like `toPlainText`, but without inline
	 * code or bare web and email addresses either. Each one left out, like each block, ends a run, so
	 * a phrase is never read across it. An image's description reads as it renders, as plain text.
	 */
	static toFilteredProse(markdown: string): string[] {
		return MarkdownRenderer.parser
			.parse(markdown, {})
			.filter((token) => !MarkdownRenderer.SKIPPED_PLAIN_TEXT_BLOCKS.has(token.type))
			.flatMap((token) => MarkdownRenderer.proseRuns(token.children ?? []))
			.filter((run) => run.trim());
	}

	/**
	 * Parses `markdown` once, extracts its kept links, hides any standalone bare links chosen by
	 * `findReplaceableAddresses`, and renders the resulting HTML. Avoids double-parsing when a
	 * component needs both link previews and rendered HTML.
	 */
	static renderWithLinks(
		markdown: string,
		topHeadingLevel: 2 | 3,
		mentionedUsernames: readonly string[],
		findReplaceableAddresses: (links: MarkdownLink[]) => ReadonlySet<string>
	): RenderedMarkdownWithLinks {
		const removedLinkAddresses: string[] = [];
		const env = {
			topHeadingLevel,
			mentionedUsernames: new Set(mentionedUsernames),
			replaceableLinkAddresses: undefined as ReadonlySet<string> | undefined,
			removedLinkAddresses
		};
		let tokens = MarkdownRenderer.parser.parse(markdown, env);
		const links = MarkdownRenderer.extractLinks(tokens);
		const replaceableAddresses = findReplaceableAddresses(links);
		if (replaceableAddresses.size > 0) {
			tokens = MarkdownRenderer.hideStandaloneLinks(
				tokens,
				replaceableAddresses,
				removedLinkAddresses
			);
		}
		const html = MarkdownRenderer.parser.renderer.render(
			tokens,
			MarkdownRenderer.parser.options,
			env
		);
		return { html, links, removedLinkAddresses };
	}

	/**
	 * The links `toHtml` keeps, in reading order. `text` is null for a bare address, whose text is
	 * the address itself.
	 */
	static toLinks(markdown: string): MarkdownLink[] {
		return MarkdownRenderer.extractLinks(MarkdownRenderer.parser.parse(markdown, {}));
	}

	private static extractLinks(tokens: Token[]): MarkdownLink[] {
		const links: MarkdownLink[] = [];
		for (const blockToken of tokens) {
			const inlineTokens = blockToken.children ?? [];
			inlineTokens.forEach((token, index) => {
				if (token.type !== 'link_open') return;
				const isBareAddress = token.markup === 'linkify' || token.markup === 'autolink';
				const closingIndex = inlineTokens.findIndex(
					(candidate, candidateIndex) => candidateIndex > index && candidate.type === 'link_close'
				);
				const text = MarkdownRenderer.inlineText(
					inlineTokens.slice(index + 1, closingIndex)
				).trim();
				links.push({
					address: String(token.attrGet('href') ?? ''),
					text: isBareAddress || !text ? null : text
				});
			});
		}
		return links;
	}

	private static hideStandaloneLinks(
		tokens: Token[],
		replaceableAddresses: ReadonlySet<string>,
		removedAddresses: string[]
	): Token[] {
		tokens.forEach((blockToken, index) => {
			// Only top-level paragraphs, so a list item or quote is never left empty.
			const isParagraphText =
				tokens[index - 1]?.type === 'paragraph_open' && blockToken.level === 1;
			if (blockToken.type !== 'inline' || !blockToken.children || !isParagraphText) return;
			blockToken.children = MarkdownRenderer.withoutStandaloneLinks(
				blockToken.children,
				replaceableAddresses,
				removedAddresses
			);
		});
		return MarkdownRenderer.withoutEmptyParagraphs(tokens);
	}

	private static createParser(): MarkdownIt {
		const parser = createMarkdownParser('default', { html: false, linkify: true, breaks: true });
		// Every address parses, so an image always shows just its description; links are checked
		// after parsing instead.
		parser.validateLink = () => true;
		// Reads `@username` as a mention before emphasis can, so `@_sam_` stays one mention. Inside
		// an open `_` italic, trailing underscores close it instead, as in `_ask @kim_`. Link text
		// takes no mentions, even when the link itself is dropped later.
		parser.inline.ruler.before('emphasis', 'mention', (state, silent) => {
			if (state.src.charCodeAt(state.pos) !== 0x40 || state.linkLevel > 0) return false;
			if (MarkdownRenderer.isAttachedToPreviousText(state)) return false;
			const pattern = MarkdownRenderer.MENTION_PATTERN;
			pattern.lastIndex = state.pos;
			const match = pattern.exec(state.src);
			if (!match) return false;
			let mentionText = match[0];
			if (MarkdownRenderer.isUnderscoreEmphasisOpen(state)) {
				// Keeps `@` and the three characters a username needs at least.
				const closingUnderscores = mentionText.length - mentionText.replace(/_+$/, '').length;
				mentionText = mentionText.slice(0, Math.max(4, mentionText.length - closingUnderscores));
			}
			if (!silent) {
				const token = state.push('mention', '', 0);
				token.content = mentionText;
			}
			state.pos += mentionText.length;
			return true;
		});

		parser.core.ruler.push('remove_disallowed_links', (state) => {
			for (const blockToken of state.tokens) {
				if (!blockToken.children) continue;
				// An autolink can sit inside a link's text, so openings and closings pair up like brackets.
				// A link inside a kept link is dropped too, because browsers can't nest them.
				const isOpenLinkKept: boolean[] = [];
				blockToken.children = blockToken.children.filter((token) => {
					if (token.type === 'link_open') {
						const isKept =
							!isOpenLinkKept.includes(true) &&
							MarkdownRenderer.ALLOWED_LINK_PATTERN.test(String(token.attrGet('href') ?? ''));
						isOpenLinkKept.push(isKept);
						return isKept;
					}
					return token.type === 'link_close' ? (isOpenLinkKept.pop() ?? true) : true;
				});
			}
		});

		parser.core.ruler.push('hide_standalone_links', (state) => {
			const replaceableAddresses = state.env.replaceableLinkAddresses as
				ReadonlySet<string> | undefined;
			const removedAddresses = state.env.removedLinkAddresses as string[] | undefined;
			if (!replaceableAddresses?.size || !removedAddresses) return;
			state.tokens = MarkdownRenderer.hideStandaloneLinks(
				state.tokens,
				replaceableAddresses,
				removedAddresses
			);
		});

		parser.renderer.rules.image = (tokens, index) =>
			parser.utils.escapeHtml(MarkdownRenderer.inlineText(tokens[index].children ?? []));

		// Wide code and tables scroll sideways, so keyboard users need to be able to focus them.
		for (const rule of ['fence', 'code_block'] as const) {
			const renderCode = parser.renderer.rules[rule]!;
			parser.renderer.rules[rule] = (tokens, index, options, env, renderer) =>
				renderCode(tokens, index, options, env, renderer).replace('<pre', '<pre tabindex="0"');
		}
		parser.renderer.rules.table_open = () => '<div class="markdown-table" tabindex="0"><table>\n';
		parser.renderer.rules.table_close = () => '</table>\n</div>\n';

		const renderLinkOpen =
			parser.renderer.rules.link_open ??
			((tokens, index, options, _env, renderer) => renderer.renderToken(tokens, index, options));
		parser.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
			tokens[index].attrSet('rel', 'nofollow ugc noopener noreferrer');
			return renderLinkOpen(tokens, index, options, env, renderer);
		};

		// Only the mentions the server confirmed become profile links; usernames are `[a-z0-9_]`.
		parser.renderer.rules.mention = (tokens, index, _options, env) => {
			const username = MarkdownRenderer.mentionedUsername(tokens[index]);
			const text = parser.utils.escapeHtml(tokens[index].content);
			const mentionedUsernames = env?.mentionedUsernames as ReadonlySet<string> | undefined;
			return mentionedUsernames?.has(username)
				? `<a href="/users/${username}" class="mention" rel="nofollow ugc noopener noreferrer">${text}</a>`
				: text;
		};

		parser.core.ruler.push('demote_headings', (state) => {
			const offset = ((state.env.topHeadingLevel as number | undefined) ?? 1) - 1;
			for (const token of state.tokens) {
				if (token.type === 'heading_open' || token.type === 'heading_close') {
					token.tag = `h${Math.min(Number(token.tag.slice(1)) + offset, 6)}`;
				}
			}
		});
		return parser;
	}

	/**
	 * Drops each line that holds nothing but a bare link to one of `addresses`, with its line break,
	 * and adds each dropped address to `removedAddresses`.
	 */
	private static withoutStandaloneLinks(
		inlineTokens: Token[],
		addresses: ReadonlySet<string>,
		removedAddresses: string[]
	): Token[] {
		const lines: Token[][] = [[]];
		const lineBreaks: Token[] = [];
		for (const token of inlineTokens) {
			if (token.type === 'softbreak' || token.type === 'hardbreak') {
				lineBreaks.push(token);
				lines.push([]);
			} else {
				lines.at(-1)!.push(token);
			}
		}
		const keptTokens: Token[] = [];
		let hasKeptLine = false;
		lines.forEach((line, index) => {
			const standaloneAddress = MarkdownRenderer.findStandaloneLinkAddress(line, addresses);
			if (standaloneAddress !== null) {
				removedAddresses.push(standaloneAddress);
				return;
			}
			if (hasKeptLine) keptTokens.push(lineBreaks[index - 1]);
			keptTokens.push(...line);
			hasKeptLine = true;
		});
		return keptTokens;
	}

	/** The address of the bare link that is all `line` holds, when it's one of `addresses`. */
	private static findStandaloneLinkAddress(
		line: Token[],
		addresses: ReadonlySet<string>
	): string | null {
		const visibleTokens = line.filter((token) => token.type !== 'text' || token.content.trim());
		const [opening, ...rest] = visibleTokens;
		const closing = rest.pop();
		const address = String(opening?.attrGet('href') ?? '');
		const isStandalone =
			opening?.type === 'link_open' &&
			(opening.markup === 'linkify' || opening.markup === 'autolink') &&
			addresses.has(address) &&
			closing?.type === 'link_close' &&
			rest.every((token) => token.type === 'text');
		return isStandalone ? address : null;
	}

	/** Paragraphs whose only line was a hidden link would otherwise leave an empty gap. */
	private static withoutEmptyParagraphs(tokens: Token[]): Token[] {
		const keptTokens: Token[] = [];
		for (let index = 0; index < tokens.length; index++) {
			const isEmptyParagraph =
				tokens[index].type === 'paragraph_open' && tokens[index + 1]?.children?.length === 0;
			if (isEmptyParagraph) {
				index += 2;
				continue;
			}
			keptTokens.push(tokens[index]);
		}
		return keptTokens;
	}

	/** Whether the `@` at `state.pos` continues a word, an email address, or a path. */
	private static isAttachedToPreviousText(state: StateInline): boolean {
		const previousCharacter =
			Array.from(state.src.slice(Math.max(0, state.pos - 2), state.pos)).at(-1) ?? '';
		if (!MarkdownRenderer.ATTACHED_CHARACTER_PATTERN.test(previousCharacter)) return false;
		// An `_` that just opened emphasis, as in `_@kim_`, isn't part of a word.
		const lastDelimiter = state.delimiters.at(-1);
		const followsOpeningEmphasis =
			previousCharacter === '_' &&
			state.pending === '' &&
			lastDelimiter?.open === true &&
			lastDelimiter.token === state.tokens.length - 1;
		return !followsOpeningEmphasis;
	}

	/**
	 * Whether an `_` emphasis is still open at this point. Markdown pairs delimiters only after the
	 * whole line is read, so openers and closers are matched here the same simple way.
	 */
	private static isUnderscoreEmphasisOpen(state: StateInline): boolean {
		let openCount = 0;
		for (const delimiter of state.delimiters) {
			if (delimiter.marker !== 0x5f) continue;
			if (delimiter.close && openCount > 0) openCount -= 1;
			else if (delimiter.open) openCount += 1;
		}
		return openCount > 0;
	}

	/** Usernames are stored lowercase, so `@Alex_M` mentions `alex_m`. */
	private static mentionedUsername(mentionToken: Token): string {
		return mentionToken.content.slice(1).toLowerCase();
	}

	private static proseRuns(tokens: Token[]): string[] {
		const runs = [''];
		let bareLinkDepth = 0;
		for (const token of tokens) {
			const isBareLink = token.markup === 'linkify' || token.markup === 'autolink';
			if (token.type === 'link_open' && isBareLink) {
				bareLinkDepth += 1;
				runs.push('');
			} else if (token.type === 'link_close' && isBareLink) bareLinkDepth -= 1;
			else if (bareLinkDepth > 0) continue;
			else if (token.type === 'code_inline') runs.push('');
			else if (token.type === 'softbreak' || token.type === 'hardbreak')
				runs[runs.length - 1] += ' ';
			else if (token.type === 'text' || token.type === 'mention')
				runs[runs.length - 1] += token.content;
			else if (token.type === 'image')
				runs[runs.length - 1] += MarkdownRenderer.inlineText(token.children ?? []);
		}
		return runs;
	}

	private static inlineText(tokens: Token[]): string {
		return tokens
			.map((token) => {
				if (token.type === 'softbreak' || token.type === 'hardbreak') return ' ';
				if (token.type === 'image') return MarkdownRenderer.inlineText(token.children ?? []);
				return ['text', 'code_inline', 'mention'].includes(token.type) ? token.content : '';
			})
			.join('');
	}
}
