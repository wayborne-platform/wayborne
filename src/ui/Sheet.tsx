import type { ReactNode } from "react";
import { Animated, Modal, Pressable, Text, View } from "react-native";
import { useSlideIn } from "@/lib/useSlideIn";
import { Icon } from "./Icon";

/**
 * A bottom sheet over a dimmed screen, built on a transparent `Modal` as the legacy pairing and
 * troubleshooting sheets are (components/AdapterSelectionModal.tsx): a raised card with 22pt top
 * corners, a title, a line under it, a close button, and a rule before `children`. The card slides
 * up on open. Android back and the close button call `onClose`; the dim takes no touch. A sheet
 * rendered inside another sheet's children stacks over it. Its parts have testIDs `<testID>`,
 * `-title` and `-close`.
 */
export function Sheet({
  testID,
  visible,
  onClose,
  title,
  subtitle,
  closeLabel,
  children,
}: {
  testID: string;
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  closeLabel: string;
  children: ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {visible ? (
        <SheetCard
          testID={testID}
          onClose={onClose}
          title={title}
          subtitle={subtitle}
          closeLabel={closeLabel}
        >
          {children}
        </SheetCard>
      ) : null}
    </Modal>
  );
}

/** The dim and the card. Mounted on each open, so it slides up each time. */
function SheetCard({
  testID,
  onClose,
  title,
  subtitle,
  closeLabel,
  children,
}: {
  testID: string;
  onClose: () => void;
  title: string;
  subtitle: string;
  closeLabel: string;
  children: ReactNode;
}) {
  const translateY = useSlideIn(800);
  return (
    <View className="flex-1 justify-end">
      <View className="absolute inset-0 bg-sheet-scrim" />
      <Animated.View
        testID={testID}
        style={{ transform: [{ translateY }] }}
        className="max-h-sheet-max w-full rounded-t-sheet bg-card px-4.5 pt-4.5 pb-safe-offset-6 shadow-raised"
      >
        <View className="mb-2 flex-row items-start justify-between">
          <View className="flex-1">
            <Text
              testID={`${testID}-title`}
              accessibilityRole="header"
              className="text-sheet-title text-text"
            >
              {title}
            </Text>
            <Text className="mt-0.5 text-subtitle text-text-secondary">{subtitle}</Text>
          </View>
          <Pressable
            testID={`${testID}-close`}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={onClose}
            className="size-11 items-center justify-center active:opacity-60"
          >
            <Icon name="close" className="text-icon-lg text-text" />
          </Pressable>
        </View>
        <View className="border-t border-sheet-rule pt-4">{children}</View>
      </Animated.View>
    </View>
  );
}
