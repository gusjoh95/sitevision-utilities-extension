export default {
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    messages: {
      tooltipMismatch:
        "The text content of the 'sr-only' element does not match the tooltip attribute.",
      tooltipI18nMismatch:
        "The 'sr-only' description must use the same localization key as 'data-i18n-tooltip'.",
      syncText: "Sync 'sr-only' text with tooltip attribute",
    },
  },

  create(context) {
    const normalizeText = (text) => text.replace(/\s+/g, ' ').trim();
    const getTextContent = (node) => {
      if (typeof node.value === 'string') return node.value;
      return node.children?.map((child) => getTextContent(child)).join('') ?? '';
    };

    const hasLocalizationKey = (node, key) =>
      node.attributes?.some(
        (attr) => attr.key.value === 'data-i18n' && attr.value?.value === key
      ) || node.children?.some((child) => hasLocalizationKey(child, key));

    const getSrOnlyNodeAndText = (tagNode) => {
      if (!tagNode.children) return null;

      for (const child of tagNode.children) {
        const classAttr = child.attributes?.find((attr) => attr.key.value === 'class');
        const classVal = classAttr?.value?.value ?? '';

        if (/\bsr-only\b/.test(classVal)) {
          return { node: child, text: getTextContent(child).trim() };
        }

        const nested = getSrOnlyNodeAndText(child);
        if (nested !== null) return nested;
      }
      return null;
    };

    return {
      Tag(node) {
        const ariaLabelAttr = node.attributes.find((attr) => attr.key.value === 'aria-label');
        const dataTooltipAttr = node.attributes.find((attr) => attr.key.value === 'data-tooltip');
        const localizedTooltipAttr = node.attributes.find(
          (attr) => attr.key.value === 'data-i18n-tooltip'
        );

        const activeTooltipAttr = dataTooltipAttr || (!localizedTooltipAttr && ariaLabelAttr);
        if (!activeTooltipAttr && !localizedTooltipAttr) return;

        const srOnlyResult = getSrOnlyNodeAndText(node);
        if (!srOnlyResult) return;

        if (localizedTooltipAttr) {
          const key = localizedTooltipAttr.value?.value?.trim();
          if (!key || !hasLocalizationKey(srOnlyResult.node, key)) {
            context.report({ node: localizedTooltipAttr, messageId: 'tooltipI18nMismatch' });
          }
        }

        if (!activeTooltipAttr) return;
        const tooltipText = activeTooltipAttr.value?.value ?? '';

        if (normalizeText(tooltipText) !== normalizeText(srOnlyResult.text)) {
          context.report({
            node: activeTooltipAttr,
            messageId: 'tooltipMismatch',
            suggest: [
              {
                messageId: 'syncText',
                fix(fixer) {
                  const textNode = srOnlyResult.node.children?.[0];
                  if (!textNode) return null;
                  return fixer.replaceText(textNode, tooltipText);
                },
              },
            ],
          });
        }
      },
    };
  },
};
