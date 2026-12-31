.PHONY: preflight build verify clean

preflight:
	bash scripts/preflight.sh

build:
	cd android && ./gradlew :app:assembleDebug

release:
	cd android && ./gradlew :app:assembleRelease

verify:
	bash scripts/verify.sh

clean:
	cd android && ./gradlew clean
