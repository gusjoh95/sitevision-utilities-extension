export default {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      missingSrOnly:
        "Elements with a tooltip should contain a descendant with the 'sr-only' class or have an accessible label.",
    },
  },

  create(context) {
    const hasSrOnlyDescendant = (tagNode) => {
      if (!tagNode.children) {
        return false;
      }

      return tagNode.children.some((child) => {
        const classAttr = child.attributes?.find((attr) => attr.key.value === 'class');
        const classVal = classAttr?.value?.value ?? '';

        if (/\bsr-only\b/.test(classVal)) {
          return true;
        }

        return hasSrOnlyDescendant(child);
      });
    };

    return {
      Tag(node) {
        const tooltipAttr = node.attributes.find(
          (attribute) =>
            attribute.key.value === 'data-tooltip' || attribute.key.value === 'data-i18n-tooltip'
        );

        if (!tooltipAttr) {
          return;
        }

        const hasAriaLabel = node.attributes.some(
          (attribute) =>
            (attribute.key.value === 'aria-label' ||
              attribute.key.value === 'data-i18n-aria-label') &&
            attribute.value?.value?.trim()
        );

        if (!hasAriaLabel && !hasSrOnlyDescendant(node)) {
          context.report({
            node: tooltipAttr,
            messageId: 'missingSrOnly',
          });
        }
      },
    };
  },
};
