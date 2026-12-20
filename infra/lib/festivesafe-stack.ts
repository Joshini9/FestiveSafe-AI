import { execFileSync } from "child_process";
import * as path from "path";
import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

export interface FestiveSafeStackProps extends cdk.StackProps {
  stage: string;
}

export class FestiveSafeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: FestiveSafeStackProps) {
    super(scope, id, props);

    const isProd = props.stage === "prod";
    const removalPolicy = isProd
      ? cdk.RemovalPolicy.RETAIN
      : cdk.RemovalPolicy.DESTROY;

    // 1. DynamoDB Single-Table (On-Demand for cost control)
    const coreTable = new dynamodb.Table(this, "CoreTable", {
      tableName: `festivesafe-${props.stage}-core`,
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: isProd,
      },
      removalPolicy,
    });

    coreTable.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    coreTable.addGlobalSecondaryIndex({
      indexName: "GSI2",
      partitionKey: { name: "GSI2PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI2SK", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 2. Private S3 Evidence Bucket
    const evidenceBucket = new s3.Bucket(this, "EvidenceBucket", {
      bucketName: `festivesafe-${props.stage}-evidence-${cdk.Aws.ACCOUNT_ID}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      autoDeleteObjects: !isProd,
      removalPolicy,
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET],
          allowedOrigins: ["*"],
          allowedHeaders: ["*"],
          maxAge: 3000,
        },
      ],
    });

    // 3. Cognito User Pool & Role Groups
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: `festivesafe-${props.stage}-users`,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      customAttributes: {
        event_ids: new cognito.StringAttribute({ mutable: true }),
        responder_id: new cognito.StringAttribute({ mutable: true }),
      },
      passwordPolicy: {
        minLength: 10,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy,
    });

    const userPoolClient = new cognito.UserPoolClient(this, "UserPoolClient", {
      userPool,
      userPoolClientName: `festivesafe-${props.stage}-web`,
      authFlows: {
        userPassword: true,
        userSrp: true,
      },
      generateSecret: false,
    });

    for (const groupName of ["Administrator", "Coordinator", "Responder"]) {
      new cognito.CfnUserPoolGroup(this, `Group${groupName}`, {
        userPoolId: userPool.userPoolId,
        groupName,
      });
    }

    // 4. Health Check Lambda (ARM64 for cost efficiency)
    const healthLogGroup = new logs.LogGroup(this, "HealthLogGroup", {
      retention: isProd
        ? logs.RetentionDays.TWO_WEEKS
        : logs.RetentionDays.ONE_WEEK,
      removalPolicy,
    });

    const backendRoot = path.join(__dirname, "../../backend");
    const bundleScript = path.join(backendRoot, "scripts/bundle-lambdas.mjs");
    const backendCode = lambda.Code.fromAsset(backendRoot, {
      exclude: [
        "node_modules",
        "dist",
        "dist-lambda",
        ".local-data",
        "src/tests",
      ],
      bundling: {
        image: lambda.Runtime.NODEJS_22_X.bundlingImage,
        command: [
          "bash",
          "-c",
          "npm ci --omit=dev && node scripts/bundle-lambdas.mjs /asset-output",
        ],
        local: {
          tryBundle(outputDir: string) {
            execFileSync(process.execPath, [bundleScript, outputDir], {
              cwd: backendRoot,
              stdio: "inherit",
            });
            return true;
          },
        },
      },
    });

    const qrSigningSecretParam = new cdk.CfnParameter(this, "QrSigningSecret", {
      type: "String",
      noEcho: true,
      minLength: 32,
      description:
        "Required HMAC-SHA256 secret (min 32 chars) for signing zone QR tokens. Pass via --parameters QrSigningSecret=...",
    });

    const referenceHashSaltParam = new cdk.CfnParameter(
      this,
      "ReferenceHashSalt",
      {
        type: "String",
        noEcho: true,
        minLength: 16,
        description:
          "Required salt (min 16 chars) for SHA-256 public reference code hashing. Pass via --parameters ReferenceHashSalt=...",
      }
    );

    const commonLambdaEnv = {
      STAGE: props.stage,
      PERSISTENCE_MODE: "dynamodb",
      AUTH_MODE: "cognito",
      DYNAMODB_TABLE_NAME: coreTable.tableName,
      EVIDENCE_BUCKET_NAME: evidenceBucket.bucketName,
      COGNITO_USER_POOL_ID: userPool.userPoolId,
      COGNITO_CLIENT_ID: userPoolClient.userPoolClientId,
      QR_SIGNING_SECRET: qrSigningSecretParam.valueAsString,
      REFERENCE_HASH_SALT: referenceHashSaltParam.valueAsString,
      BEDROCK_REGION: "ap-south-1",
      BEDROCK_MODEL_ID: "apac.amazon.nova-lite-v1:0",
      BEDROCK_ENABLED: "false",
      BEDROCK_MAX_INPUT_CHARS: "1500",
      BEDROCK_MAX_OUTPUT_TOKENS: "300",
    };

    const healthFn = new lambda.Function(this, "HealthFunction", {
      functionName: `festivesafe-${props.stage}-health`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "handlers/health.handler",
      code: backendCode,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      logGroup: healthLogGroup,
      environment: commonLambdaEnv,
    });

    const eventsFn = new lambda.Function(this, "EventsFunction", {
      functionName: `festivesafe-${props.stage}-events`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "handlers/events.handler",
      code: backendCode,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: commonLambdaEnv,
    });

    const publicFn = new lambda.Function(this, "PublicFunction", {
      functionName: `festivesafe-${props.stage}-public`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "handlers/public.handler",
      code: backendCode,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: commonLambdaEnv,
    });

    const incidentsFn = new lambda.Function(this, "IncidentsFunction", {
      functionName: `festivesafe-${props.stage}-incidents`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "handlers/incidents.handler",
      code: backendCode,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: commonLambdaEnv,
    });

    const respondersFn = new lambda.Function(this, "RespondersFunction", {
      functionName: `festivesafe-${props.stage}-responders`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "handlers/responders.handler",
      code: backendCode,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: commonLambdaEnv,
    });

    const authFn = new lambda.Function(this, "AuthFunction", {
      functionName: `festivesafe-${props.stage}-auth`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "handlers/auth.handler",
      code: backendCode,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: {
        ...commonLambdaEnv,
        AUTH_MODE: "cognito",
        COGNITO_USER_POOL_ID: userPool.userPoolId,
        COGNITO_CLIENT_ID: userPoolClient.userPoolClientId,
      },
    });

    coreTable.grantReadWriteData(eventsFn);
    coreTable.grantReadWriteData(publicFn);
    coreTable.grantReadWriteData(incidentsFn);
    coreTable.grantReadWriteData(respondersFn);
    coreTable.grantReadData(authFn);
    evidenceBucket.grantPut(publicFn);
    evidenceBucket.grantRead(incidentsFn);

    const novaLiteInferenceProfileArn = `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/apac.amazon.nova-lite-v1:0`;
    const apacNovaLiteDestinationRegions = [
      "ap-south-1",
      "ap-northeast-1",
      "ap-northeast-2",
      "ap-northeast-3",
      "ap-southeast-1",
      "ap-southeast-2",
    ] as const;
    const bedrockInvokePolicy = new iam.PolicyStatement({
      actions: ["bedrock:InvokeModel"],
      resources: [
        novaLiteInferenceProfileArn,
        ...apacNovaLiteDestinationRegions.map(
          (destRegion) =>
            `arn:aws:bedrock:${destRegion}::foundation-model/amazon.nova-lite-v1:0`
        ),
      ],
    });
    publicFn.addToRolePolicy(bedrockInvokePolicy);
    incidentsFn.addToRolePolicy(bedrockInvokePolicy);

    // 5. API Gateway HTTP API (lower cost than REST API) with stage throttling
    const httpApi = new apigwv2.HttpApi(this, "HttpApi", {
      apiName: `festivesafe-${props.stage}-api`,
      corsPreflight: {
        allowHeaders: ["authorization", "content-type"],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PATCH,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowOrigins: ["*"],
      },
    });

    const defaultStage = httpApi.defaultStage?.node.defaultChild as
      | apigwv2.CfnStage
      | undefined;
    if (defaultStage) {
      defaultStage.defaultRouteSettings = {
        throttlingBurstLimit: 100,
        throttlingRateLimit: 50,
      };
      defaultStage.routeSettings = {
        "POST /public/reports": {
          throttlingBurstLimit: 20,
          throttlingRateLimit: 10,
        },
        "POST /public/reports/upload-url": {
          throttlingBurstLimit: 20,
          throttlingRateLimit: 10,
        },
        "GET /public/status/{referenceCode}": {
          throttlingBurstLimit: 30,
          throttlingRateLimit: 15,
        },
      };
    }

    const eventsIntegration = new HttpLambdaIntegration("EventsIntegration", eventsFn);
    const publicIntegration = new HttpLambdaIntegration("PublicIntegration", publicFn);
    const incidentsIntegration = new HttpLambdaIntegration(
      "IncidentsIntegration",
      incidentsFn
    );
    const respondersIntegration = new HttpLambdaIntegration(
      "RespondersIntegration",
      respondersFn
    );

    httpApi.addRoutes({
      path: "/health",
      methods: [apigwv2.HttpMethod.GET],
      integration: new HttpLambdaIntegration("HealthIntegration", healthFn),
    });

    httpApi.addRoutes({
      path: "/auth/me",
      methods: [apigwv2.HttpMethod.GET],
      integration: new HttpLambdaIntegration("AuthIntegration", authFn),
    });

    httpApi.addRoutes({
      path: "/events",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: eventsIntegration,
    });
    httpApi.addRoutes({
      path: "/events/{eventId}",
      methods: [apigwv2.HttpMethod.PATCH],
      integration: eventsIntegration,
    });
    httpApi.addRoutes({
      path: "/events/{eventId}/zones",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: eventsIntegration,
    });
    httpApi.addRoutes({
      path: "/events/{eventId}/zones/{zoneId}",
      methods: [apigwv2.HttpMethod.PATCH],
      integration: eventsIntegration,
    });
    httpApi.addRoutes({
      path: "/events/{eventId}/qr",
      methods: [apigwv2.HttpMethod.POST],
      integration: eventsIntegration,
    });

    httpApi.addRoutes({
      path: "/public/qr/{token}",
      methods: [apigwv2.HttpMethod.GET],
      integration: publicIntegration,
    });
    httpApi.addRoutes({
      path: "/public/reports",
      methods: [apigwv2.HttpMethod.POST],
      integration: publicIntegration,
    });
    httpApi.addRoutes({
      path: "/public/reports/upload-url",
      methods: [apigwv2.HttpMethod.POST],
      integration: publicIntegration,
    });
    httpApi.addRoutes({
      path: "/public/status/{referenceCode}",
      methods: [apigwv2.HttpMethod.GET],
      integration: publicIntegration,
    });

    httpApi.addRoutes({
      path: "/events/{eventId}/incidents",
      methods: [apigwv2.HttpMethod.GET],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/events/{eventId}/audit",
      methods: [apigwv2.HttpMethod.GET],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}",
      methods: [apigwv2.HttpMethod.GET],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/status",
      methods: [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.PATCH],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/priority",
      methods: [apigwv2.HttpMethod.PATCH, apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/notes",
      methods: [apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/assign",
      methods: [apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/review-completion",
      methods: [apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/ai-review",
      methods: [apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/ai-retry",
      methods: [apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });
    httpApi.addRoutes({
      path: "/incidents/{incidentId}/links",
      methods: [apigwv2.HttpMethod.POST],
      integration: incidentsIntegration,
    });

    httpApi.addRoutes({
      path: "/events/{eventId}/responders",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: respondersIntegration,
    });
    httpApi.addRoutes({
      path: "/responders/{responderId}/status",
      methods: [apigwv2.HttpMethod.PATCH],
      integration: respondersIntegration,
    });
    httpApi.addRoutes({
      path: "/responders/{responderId}/assignments",
      methods: [apigwv2.HttpMethod.GET],
      integration: respondersIntegration,
    });
    httpApi.addRoutes({
      path: "/assignments/{assignmentId}/acknowledge",
      methods: [apigwv2.HttpMethod.POST],
      integration: respondersIntegration,
    });
    httpApi.addRoutes({
      path: "/assignments/{assignmentId}/start",
      methods: [apigwv2.HttpMethod.POST],
      integration: respondersIntegration,
    });
    httpApi.addRoutes({
      path: "/assignments/{assignmentId}/complete",
      methods: [apigwv2.HttpMethod.POST],
      integration: respondersIntegration,
    });

    // Outputs
    new cdk.CfnOutput(this, "ApiBaseUrl", { value: httpApi.apiEndpoint });
    new cdk.CfnOutput(this, "CoreTableName", { value: coreTable.tableName });
    new cdk.CfnOutput(this, "EvidenceBucketName", {
      value: evidenceBucket.bucketName,
    });
    new cdk.CfnOutput(this, "CognitoUserPoolId", {
      value: userPool.userPoolId,
    });
    new cdk.CfnOutput(this, "CognitoClientId", {
      value: userPoolClient.userPoolClientId,
    });
  }
}
