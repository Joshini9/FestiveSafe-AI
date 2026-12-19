#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { FestiveSafeStack } from "../lib/festivesafe-stack";

const app = new cdk.App();

const stage = (app.node.tryGetContext("stage") as string | undefined) ?? "dev";
const region = "ap-south-1";

new FestiveSafeStack(app, `FestiveSafe-${stage}`, {
  stage,
  env: {
    region,
  },
  description: `FestiveSafe AI (${stage}) infrastructure in ${region}`,
});
