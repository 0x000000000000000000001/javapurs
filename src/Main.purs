module Main (main) where

import Prelude

import Data.Either (Either(..))
import Effect (Effect)
import Effect.Aff (runAff_)
import Effect.Console as Console
import Effect.Exception (message)
import Javapurs.Config (Command(..), help, parseArgs)
import Javapurs.Driver (compile)
import Javapurs.Metrics as Metrics

foreign import cliArgs :: Effect (Array String)
foreign import exitWithCode :: Int -> Effect Unit

main :: Effect Unit
main = do
  args <- cliArgs
  case parseArgs args of
    Left problem -> do
      Console.error ("javapurs: " <> problem <> "\nRun javapurs --help for usage.")
      exitWithCode 2
    Right Help -> Console.log help
    Right (Compile config) -> runAff_ onComplete $ Metrics.measure "backend total" \_ -> compile config
  where
  onComplete = case _ of
    Right _ -> pure unit
    Left problem -> do
      Console.error ("javapurs: " <> message problem)
      exitWithCode 1
