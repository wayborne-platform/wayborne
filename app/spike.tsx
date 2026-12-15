import { useState } from "react";
import { PermissionsAndroid, Pressable, ScrollView, Text } from "react-native";
import { waycanPresence } from "../modules/waycan-presence";

/*
 * Spike screen for hands-free start on Android. Open it with the link
 * wayborne-redo-dev://spike. Buttons run the one-time setup in order.
 */

const textStyle = { color: "#fff", fontSize: 15 } as const;
const buttonStyle = { backgroundColor: "#1d4ed8", padding: 14, borderRadius: 10, marginTop: 10 };

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={buttonStyle} onPress={onPress}>
      <Text style={textStyle}>{label}</Text>
    </Pressable>
  );
}

export default function SpikeScreen() {
  const [lines, setLines] = useState<string[]>([]);
  const say = (line: string) => {
    console.log(`[WaycanWake] wall=${Date.now()} ui ${line}`);
    setLines((all) => [`${new Date().toISOString().slice(11, 19)} ${line}`, ...all].slice(0, 30));
  };
  const run = (label: string, step: () => Promise<unknown> | unknown) => async () => {
    try {
      say(`${label}: ${JSON.stringify(await step())}`);
    } catch (error) {
      say(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const module = waycanPresence;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#000" }} contentContainerStyle={{ padding: 16, paddingTop: 60 }}>
      <Text style={{ ...textStyle, fontSize: 22 }}>Hands-free spike</Text>
      {module === null ? (
        <Text style={textStyle}>The WaycanPresence module is not in this build.</Text>
      ) : (
        <>
          <Text style={textStyle}>Supported: {String(module.supported())}</Text>
          <Button
            label="1. Allow Bluetooth and notifications"
            onPress={run("permissions", () =>
              PermissionsAndroid.requestMultiple([
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
                PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
              ]),
            )}
          />
          <Button label="2. Associate a WayCAN" onPress={run("associate", () => module.associate())} />
          <Button
            label="3. Observe every association"
            onPress={run("observe", () =>
              module.associations().map((association) => {
                module.observe(association.id);
                return association.id;
              }),
            )}
          />
          <Button label="List associations" onPress={run("associations", () => module.associations())} />
          <Button
            label="Start drive service now (test the JS half)"
            onPress={run("start", () => module.startDriveService(module.associations()[0]?.address ?? null))}
          />
          <Button
            label="Remove every association"
            onPress={run("remove", () =>
              module.associations().map((association) => {
                module.stopObserving(association.id);
                module.disassociate(association.id);
                return association.id;
              }),
            )}
          />
        </>
      )}
      {lines.map((line, index) => (
        <Text key={index} style={{ ...textStyle, fontSize: 12, marginTop: 6 }}>
          {line}
        </Text>
      ))}
    </ScrollView>
  );
}
