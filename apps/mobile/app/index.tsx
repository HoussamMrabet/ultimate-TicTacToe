import { Link } from 'expo-router';
import { Text, View } from 'react-native';

/** Home. The hero states the game's one distinctive rule, as on web. */
export default function HomeScreen() {
  return (
    <View className="flex-1 justify-center gap-8 p-6">
      <View className="gap-3">
        <Text className="font-data text-xs uppercase tracking-widest text-ember">
          Nine boards. One game.
        </Text>
        <Text className="font-display text-4xl leading-tight text-chalk">
          Your move decides where they play next.
        </Text>
        <Text className="text-base leading-relaxed text-ash">
          Win a small board to claim its square. Win three squares in a row to win the game.
        </Text>
      </View>

      {/* Both destinations work offline with no account. Online play is not
          linked until the matchmaking screen exists. */}
      <View className="gap-3">
        <Link href="/play/ai" asChild>
          <Text className="rounded-md bg-ember px-6 py-4 text-center font-semibold text-void">
            Play the bot
          </Text>
        </Link>
        <Link href="/play/local" asChild>
          <Text className="rounded-md border border-lattice px-6 py-4 text-center font-medium text-chalk">
            Pass and play
          </Text>
        </Link>
      </View>
    </View>
  );
}
