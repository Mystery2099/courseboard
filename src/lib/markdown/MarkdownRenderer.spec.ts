import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from './MarkdownRenderer.ts';

describe('Markdown renderer', () => {
	it('renders common formatting', () => {
		const html = MarkdownRenderer.toHtml(
			'**bold** *italic* ~~old~~ `code`\n\n- one\n- two\n\n> quoted\n\n| A | B |\n| - | - |\n| 1 | 2 |',
			2
		);

		expect(html).toContain('<strong>bold</strong>');
		expect(html).toContain('<em>italic</em>');
		expect(html).toContain('<s>old</s>');
		expect(html).toContain('<code>code</code>');
		expect(html).toContain('<li>one</li>');
		expect(html).toContain('<blockquote>');
		expect(html).toContain('<table>');
	});

	it('keeps single line breaks and code whitespace', () => {
		expect(MarkdownRenderer.toHtml('first\nsecond', 2)).toBe('<p>first<br>\nsecond</p>\n');
		expect(MarkdownRenderer.toHtml('```\nif (x) {\n    y();\n}\n```', 2)).toContain(
			'<pre tabindex="0"><code>if (x) {\n    y();\n}\n</code></pre>'
		);
	});

	it('starts body headings below the heading they sit under', () => {
		expect(MarkdownRenderer.toHtml('# Title\n\n###### Deepest', 2)).toBe(
			'<h2>Title</h2>\n<h6>Deepest</h6>\n'
		);
		expect(MarkdownRenderer.toHtml('# Reply heading\n\n## Next', 3)).toBe(
			'<h3>Reply heading</h3>\n<h4>Next</h4>\n'
		);
	});

	it.each([
		'<script>alert(1)</script>',
		'<img src=x onerror=alert(1)>',
		'<a href="javascript:alert(1)">x</a>',
		'<iframe src="/x"></iframe>',
		'<div style="position:fixed">x</div>'
	])('shows raw HTML as text: %s', (markdown) => {
		const html = MarkdownRenderer.toHtml(markdown, 2);

		expect(html).not.toMatch(/<(?:script|img|a|iframe|div)\b/i);
		expect(html).toContain('&lt;');
	});

	it.each([
		'[x](javascript:alert(1))',
		'[x](JaVaScRiPt:alert(1))',
		'[x](&#106;avascript:alert(1))',
		'[x](vbscript:msgbox(1))',
		'[x](data:text/html;base64,PHNjcmlwdD4=)',
		'[x](data:image/png;base64,AAAA)',
		'[x](file:///etc/passwd)',
		'[x](//evil.example)',
		'[x](#section)',
		'[x][ref]\n\n[ref]: javascript:alert(1)',
		'<javascript:alert(1)>'
	])('refuses unsafe link addresses: %s', (markdown) => {
		const html = MarkdownRenderer.toHtml(markdown, 2);

		expect(html).not.toContain('href');
		expect(html).not.toContain('](');
	});

	it('never nests links or leaves a stray closing tag', () => {
		expect(MarkdownRenderer.toHtml('[<https://ok.example>](javascript:x)', 2)).toBe(
			'<p><a href="https://ok.example" rel="nofollow ugc noopener noreferrer">https://ok.example</a></p>\n'
		);
		expect(MarkdownRenderer.toHtml('[outer <javascript:alert(1)>](javascript:alert(2))', 2)).toBe(
			'<p>outer javascript:alert(1)</p>\n'
		);
		expect(MarkdownRenderer.toHtml('[before <https://a.example> after](/courses/abc)', 2)).toBe(
			'<p><a href="/courses/abc" rel="nofollow ugc noopener noreferrer">before https://a.example after</a></p>\n'
		);
	});

	it('allows web, email, and same-site links and marks them as user content', () => {
		expect(MarkdownRenderer.toHtml('[docs](https://example.com/a)', 2)).toContain(
			'<a href="https://example.com/a" rel="nofollow ugc noopener noreferrer">docs</a>'
		);
		expect(MarkdownRenderer.toHtml('[mail](mailto:prof@example.edu)', 2)).toContain(
			'href="mailto:prof@example.edu"'
		);
		expect(MarkdownRenderer.toHtml('[course](/courses/abc)', 2)).toContain('href="/courses/abc"');
		// Browsers read `/\` as `//`; the encoded backslash keeps it a path on this site.
		expect(MarkdownRenderer.toHtml('[x](/\\evil.example)', 2)).toContain('href="/%5Cevil.example"');
		expect(MarkdownRenderer.toHtml('see https://example.com', 2)).toContain(
			'href="https://example.com"'
		);
	});

	it.each([
		'![a "chart"](https://evil.example/track.png)',
		'![a "chart"](//evil.example/track.png)',
		'![a "chart"](data:image/png;base64,AAAA)',
		'![a "chart"](chart.png)'
	])('shows only the description of an image: %s', (markdown) => {
		expect(MarkdownRenderer.toHtml(markdown, 2)).toBe('<p>a &quot;chart&quot;</p>\n');
	});

	it('lets keyboard users focus code blocks and tables, which scroll sideways', () => {
		expect(MarkdownRenderer.toHtml('```\ncode\n```', 2)).toContain('<pre tabindex="0">');
		expect(MarkdownRenderer.toHtml('    indented', 2)).toContain('<pre tabindex="0">');
		expect(MarkdownRenderer.toHtml('| A |\n| - |\n| 1 |', 2)).toMatch(
			/^<div class="markdown-table" tabindex="0"><table>[\s\S]*<\/table>\n<\/div>\n$/
		);
	});

	it('handles deeply nested input without failing', () => {
		const nested = '> '.repeat(5000) + 'deep';

		expect(() => MarkdownRenderer.toHtml(nested, 2)).not.toThrow();
		expect(() => MarkdownRenderer.toHtml('*'.repeat(20000), 2)).not.toThrow();
	});

	it('lists only the links it keeps, with the text an author wrote for them', () => {
		const markdown =
			'See https://a.example/1.png and [b](https://b.example)\n\n`https://c.example/x.png`\n\n[x](javascript:alert(1)) ![img](https://d.example/y.png)';

		expect(MarkdownRenderer.toLinks(markdown)).toEqual([
			{ address: 'https://a.example/1.png', text: null },
			{ address: 'https://b.example', text: 'b' }
		]);
	});

	it('reads plain text without formatting, link addresses, or code blocks', () => {
		const markdown =
			'## Tips\n\n- Read the **[manual](https://example.com/manual)** first!\n\n```js\nsecret()\n```\n\nRun `npm test`\nnow ![diagram](https://example.com/x.png)';

		expect(MarkdownRenderer.toPlainText(markdown)).toBe(
			'Tips Read the manual first! Run npm test now diagram'
		);
	});

	it('finds mentions only in ordinary text', () => {
		const markdown =
			'Thanks @Alex_M and @sam, again @alex_m.\n\n`@in_code` [@in_link](https://example.com) mail a@bob.example\n\n```\n@fenced\n```\n\nnot@word @no @this_name_is_far_too_long_for_a_username';

		expect(MarkdownRenderer.toMentionedUsernames(markdown)).toEqual(['alex_m', 'sam']);
		expect(
			MarkdownRenderer.toMentionedUsernames(
				'\\@escaped [@dropped_link](ftp://example.com) ![@in_image](https://example.com/x.png) team!@alice.example @samé 𐐀@lee'
			)
		).toEqual([]);
	});

	it('keeps underscores in a mention instead of reading them as italics', () => {
		expect(MarkdownRenderer.toMentionedUsernames('cc @_sam_ and _@kim_')).toEqual(['_sam_', 'kim']);
		expect(MarkdownRenderer.toMentionedUsernames('_ask @kim_ and @kim_')).toEqual(['kim', 'kim_']);
		expect(MarkdownRenderer.toMentionedUsernames('_ask @ab__')).toEqual(['ab_']);
		expect(
			MarkdownRenderer.toMentionedUsernames("Tell '@ann' and ~~@bob~~, not @cafe\u0301")
		).toEqual(['ann', 'bob']);
		expect(MarkdownRenderer.toMentionedUsernames('_a _b_ @sam_ and *@kim* **@lee**')).toEqual([
			'sam',
			'kim',
			'lee'
		]);
		expect(MarkdownRenderer.toHtml('_a _b_ @sam_', 3)).toBe('<p><em>a <em>b</em> @sam</em></p>\n');
		expect(MarkdownRenderer.toHtml('_ask @ab__', 3)).toBe('<p><em>ask @ab_</em></p>\n');
		expect(MarkdownRenderer.toHtml('_ask @kim_', 3, ['kim'])).toBe(
			'<p><em>ask <a href="/users/kim" class="mention" rel="nofollow ugc noopener noreferrer">@kim</a></em></p>\n'
		);
		expect(MarkdownRenderer.toHtml('cc @_sam_', 3, ['_sam_'])).toBe(
			'<p>cc <a href="/users/_sam_" class="mention" rel="nofollow ugc noopener noreferrer">@_sam_</a></p>\n'
		);
	});

	it('links only the mentions the server confirmed', () => {
		const html = MarkdownRenderer.toHtml('Ask @Alex_M or @unknown_person', 3, ['alex_m']);

		expect(html).toContain(
			'<a href="/users/alex_m" class="mention" rel="nofollow ugc noopener noreferrer">@Alex_M</a>'
		);
		expect(html).toContain(' or @unknown_person');
		expect(MarkdownRenderer.toHtml('Ask @alex_m', 3)).toBe('<p>Ask @alex_m</p>\n');
	});

	it('leaves out a replaceable bare link only when it stands alone in a top-level paragraph', () => {
		const gif = 'https://media.example.com/cat.gif';
		const render = (markdown: string) => MarkdownRenderer.render(markdown, 2, [], new Set([gif]));

		expect(render(gif)).toEqual({ html: '', removedLinkAddresses: [gif] });
		expect(render(`look at this\n${gif}`).html).toBe('<p>look at this</p>\n');
		expect(render(`look at ${gif} lol`)).toMatchObject({ removedLinkAddresses: [] });
		expect(render(`[a cat](${gif})`).html).toContain('a cat</a>');
		expect(render(`- ${gif}`).html).toContain(`href="${gif}"`);

		const singlePass = MarkdownRenderer.renderWithLinks(
			`look at this\n${gif}\n\n[docs](https://example.org)`,
			2,
			[],
			(links) => new Set(links.filter((link) => link.text === null).map((link) => link.address))
		);
		expect(singlePass.links).toEqual([
			{ address: gif, text: null },
			{ address: 'https://example.org', text: 'docs' }
		]);
		expect(singlePass.removedLinkAddresses).toEqual([gif]);
		expect(singlePass.html).toContain('look at this');
		expect(singlePass.html).not.toContain(`href="${gif}"`);
	});
});
